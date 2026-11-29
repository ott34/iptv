"""Verify playback endpoints and write a separate set of publishable playlists."""
import argparse
import collections
import concurrent.futures
import datetime
import http.client
import json
import pathlib
import random
import re
import shutil
import ssl
import subprocess
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request

TLS = ssl.create_default_context()


def fetch(url, headers, timeout, limit=262144):
    if urllib.parse.urlsplit(url).scheme not in ('http', 'https'):
        raise ValueError('unsupported HTTP protocol')
    with urllib.request.urlopen(urllib.request.Request(url, headers=headers),
                                timeout=timeout, context=TLS) as response:
        body = response.read(min(limit, 4096))
        if limit > 4096 and body.lstrip(b'\xef\xbb\xbf \r\n').startswith(b'#EXTM3U'):
            body += response.read(limit - len(body))
        return body, response.geturl(), response.headers.get('Content-Type', '')


def decode_video(entry, timeout):
    command = ['ffmpeg', '-nostdin', '-hide_banner', '-v', 'error', '-threads', '1']
    if entry['url'].startswith(('http://', 'https://')):
        command += ['-user_agent', entry.get('user_agent') or 'Mozilla/5.0']
        if entry.get('referrer'):
            command += ['-referer', entry['referrer']]
    command += ['-i', entry['url'], '-map', '0:v:0', '-frames:v', '1', '-an',
                '-progress', 'pipe:1', '-f', 'null', '-']
    try:
        result = subprocess.run(command, capture_output=True, text=True, timeout=timeout)
        frames = re.findall(r'^frame=(\d+)', result.stdout, re.MULTILINE)
        return 'passed_decoded_video' if result.returncode == 0 and any(int(n) for n in frames) else 'decoder_failed'
    except subprocess.TimeoutExpired:
        return 'decoder_timeout'


def probe(entry, timeout, decode_timeout):
    url = entry['url']
    headers = {'User-Agent': entry.get('user_agent') or 'Mozilla/5.0', 'Accept': '*/*'}
    if entry.get('referrer'):
        headers['Referer'] = entry['referrer']
    try:
        if urllib.parse.urlsplit(url).scheme not in ('http', 'https'):
            return decode_video(entry, decode_timeout)
        for _ in range(4):
            body, final_url, content_type = fetch(url, headers, timeout)
            if not body:
                return 'empty_response'
            if body.lstrip(b'\xef\xbb\xbf \r\n').startswith(b'#EXTM3U'):
                text = body.decode('utf-8-sig', errors='replace')
                lines = [line.strip() for line in text.splitlines() if line.strip()]
                variants = []
                for i, line in enumerate(lines):
                    if line.startswith('#EXT-X-STREAM-INF:') and i + 1 < len(lines):
                        rate = re.search(r'(?:^|,)BANDWIDTH=(\d+)', line.split(':', 1)[1])
                        if not lines[i + 1].startswith('#'):
                            variants.append((int(rate.group(1)) if rate else 0, lines[i + 1]))
                if variants:
                    url = urllib.parse.urljoin(final_url, min(variants)[1])
                    continue
                segments = [line for line in lines if not line.startswith('#')]
                if not segments or '#EXTINF:' not in text:
                    return 'missing_hls_segments'
                segment_url = segments[-2] if len(segments) > 1 else segments[0]
                segment, _, _ = fetch(urllib.parse.urljoin(final_url, segment_url), headers, timeout, 4096)
                if not segment or segment.lstrip().lower().startswith((b'<!doctype', b'<html', b'<?xml', b'{')):
                    return 'invalid_media_segment'
                for line in lines:
                    if line.startswith(('#EXT-X-KEY:', '#EXT-X-MAP:')):
                        uri = re.search(r'URI="([^"]+)"', line)
                        if uri and not uri.group(1).startswith('data:'):
                            resource, _, _ = fetch(urllib.parse.urljoin(final_url, uri.group(1)), headers, timeout, 4096)
                            if not resource:
                                return 'empty_hls_resource'
                return 'passed_hls'
            if b'<MPD' in body or 'dash+xml' in content_type or '.mpd' in urllib.parse.urlsplit(final_url).path:
                return decode_video(entry, decode_timeout)
            if body[0] == 0x47 or b'ftyp' in body[:32] or body.startswith((b'FLV', b'OggS', b'ID3')):
                return 'passed_media'
            return 'unrecognized_media'
        return 'playlist_nesting_limit'
    except urllib.error.HTTPError as error:
        return 'http_' + str(error.code)
    except (OSError, ValueError, http.client.HTTPException) as error:
        return type(error).__name__


def main():
    arguments = argparse.ArgumentParser(description=__doc__)
    arguments.add_argument('--input', default='temp/publish/candidates.json')
    arguments.add_argument('--output', default='temp/publish/streams')
    arguments.add_argument('--reports', default='temp/publish')
    arguments.add_argument('--workers', type=int, default=64)
    arguments.add_argument('--timeout', type=float, default=8)
    arguments.add_argument('--decode-timeout', type=float, default=30)
    args = arguments.parse_args()
    if args.workers < 1 or args.timeout <= 0 or args.decode_timeout <= 0:
        arguments.error('worker count and timeouts must be positive')
    if not shutil.which('ffmpeg'):
        arguments.error('ffmpeg is required for DASH and non-HTTP stream verification')
    started = datetime.datetime.now(datetime.timezone.utc).isoformat()
    entries = json.loads(pathlib.Path(args.input).read_text())
    jobs = collections.defaultdict(list)
    for entry in entries:
        if pathlib.Path(entry['file']).name != entry['file'] or not entry['file'].endswith('.m3u'):
            raise ValueError('candidate filenames must be playlist basenames')
        jobs[(entry['url'], entry.get('user_agent', ''), entry.get('referrer', ''))].append(entry)
    pending = collections.defaultdict(collections.deque)
    groups = list(jobs.values())
    random.Random(0).shuffle(groups)
    for group in groups:
        pending[urllib.parse.urlsplit(group[0]['url']).netloc].append(group)
    hosts = collections.deque(pending)
    active = collections.Counter()
    done = 0
    last = time.monotonic()
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as pool:
        futures = {}
        while hosts or futures:
            attempts = len(hosts)
            while hosts and len(futures) < args.workers and attempts:
                host = hosts.popleft()
                attempts -= 1
                limit = 24 if host == 'jmp2.uk' else 8 if host == 'stream.mcquack.net' else 3
                if active[host] < limit:
                    group = pending[host].popleft()
                    future = pool.submit(probe, group[0], args.timeout, args.decode_timeout)
                    futures[future] = (host, group)
                    active[host] += 1
                if pending[host]:
                    hosts.append(host)
            completed, _ = concurrent.futures.wait(futures, timeout=1, return_when=concurrent.futures.FIRST_COMPLETED)
            for future in completed:
                host, group = futures.pop(future)
                active[host] -= 1
                status = future.result()
                for entry in group:
                    entry['status'] = status
                done += 1
            if time.monotonic() - last >= 15 or done == len(groups):
                print(f'Checked {done}/{len(groups)} distinct stream/header combinations', flush=True)
                last = time.monotonic()
    passed = [entry for entry in entries if entry['status'].startswith('passed')]
    reports = pathlib.Path(args.reports)
    reports.mkdir(parents=True, exist_ok=True)
    summary = {'started_at': started, 'completed_at': datetime.datetime.now(datetime.timezone.utc).isoformat(),
               'source_entries': len(entries), 'passed_entries': len(passed), 'unique_probes': len(groups),
               'results': dict(collections.Counter(entry['status'] for entry in entries)),
               'method': 'HTTP/media-segment checks for HLS and direct media; one decoded video frame for DASH and other protocols. Availability may vary by region and time.'}
    (reports / 'probe-summary.json').write_text(json.dumps(summary, indent=2) + '\n')
    (reports / 'probe-results.json').write_text(json.dumps([{k: v for k, v in entry.items() if k != 'stanza'} for entry in entries], indent=2) + '\n')
    if not passed:
        raise ValueError('No streams passed verification; existing publication will not be replaced')
    output = pathlib.Path(args.output).resolve()
    if output == pathlib.Path.cwd().resolve() or output == (pathlib.Path.cwd() / 'streams').resolve():
        raise ValueError('Verification output must not replace source files')
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as temporary:
        staging = pathlib.Path(temporary) / 'streams'
        staging.mkdir()
        grouped = collections.defaultdict(list)
        for entry in passed:
            grouped[entry['file']].append(entry['stanza'])
        for filename, stanzas in grouped.items():
            (staging / filename).write_text('#EXTM3U\n' + '\n'.join(stanzas) + '\n')
        (staging / '.verified-streams').write_text(started)
        if output.exists():
            if not (output / '.verified-streams').is_file():
                raise ValueError('Refusing to replace a directory not created by the verifier')
            shutil.rmtree(output)
        shutil.move(str(staging), str(output))
    print(f'{len(passed)} entries passed; source playlists preserved', flush=True)


if __name__ == '__main__':
    main()
