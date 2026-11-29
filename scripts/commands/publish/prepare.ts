import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { execFileSync } from 'child_process'
import { API_DIR, PUBLIC_DIR, STREAMS_DIR, README_DIR } from '../../constants'
import { PUBLICATION_REPOSITORY } from '../../core/publication'

function main() {
  const report = process.env.PROBE_REPORT_DIR || 'temp/publish'
  const verification = JSON.parse(fs.readFileSync(path.join(report, 'probe-summary.json'), 'utf8'))
  if (!verification.passed_entries) throw new Error('No verified streams to publish')
  const results: { url: string; status: string }[] = JSON.parse(
    fs.readFileSync(path.join(report, 'probe-results.json'), 'utf8')
  )
  const passing = new Set(results.filter(entry => entry.status.startsWith('passed')).map(entry => entry.url))
  const counts: Record<string, number> = {}
  function checkDirectory(directory: string) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const filename = path.join(directory, entry.name)
      if (entry.isDirectory()) checkDirectory(filename)
      else if (entry.name.endsWith('.m3u')) {
        const content = fs.readFileSync(filename, 'utf8')
        const urls = content.split('\n').filter(line => line && !line.startsWith('#'))
        if (!content.startsWith('#EXTM3U\n') || urls.some(url => !passing.has(url))) {
          throw new Error(`Unverified or invalid playlist: ${filename}`)
        }
        counts[path.relative(PUBLIC_DIR, filename)] = urls.length
      }
    }
  }
  checkDirectory(PUBLIC_DIR)
  if (!counts['index.m3u']) throw new Error('Main playlist is empty')
  const apiStreams: { url: string }[] = JSON.parse(fs.readFileSync(path.join(API_DIR, 'streams.json'), 'utf8'))
  if (!apiStreams.length || apiStreams.some(stream => !passing.has(stream.url))) {
    throw new Error('API artifact contains unverified streams')
  }
  fs.cpSync(API_DIR, path.join(PUBLIC_DIR, 'api'), { recursive: true })
  const readme = JSON.parse(fs.readFileSync(path.join(README_DIR, 'config.json'), 'utf8')).build
  fs.copyFileSync(readme, path.join(PUBLIC_DIR, 'README.md'))
  for (const filename of ['FAQ.md', 'CONTRIBUTING.md', 'LICENSE']) {
    fs.copyFileSync(filename, path.join(PUBLIC_DIR, filename))
  }
  const digest = crypto.createHash('sha256')
  for (const filename of fs.readdirSync(STREAMS_DIR).filter(name => name.endsWith('.m3u')).sort()) {
    digest.update(filename + '\0').update(fs.readFileSync(path.join(STREAMS_DIR, filename))).update('\0')
  }
  const version = {
    generated_at: new Date().toISOString(),
    source_repository: 'https://github.com/ott34/iptv',
    source_commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    source_has_uncommitted_changes: !!execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim(),
    source_streams_sha256: digest.digest('hex'),
    publication_repository: PUBLICATION_REPOSITORY,
    verification,
    playlist_entries: counts
  }
  fs.writeFileSync(path.join(PUBLIC_DIR, 'version.json'), JSON.stringify(version, null, 2) + '\n')
  console.log(`Prepared ${Object.keys(counts).length} verified playlists for ${PUBLICATION_REPOSITORY}/iptv/`)
}

try {
  main()
} catch (error) {
  console.error(error)
  process.exitCode = 1
}
