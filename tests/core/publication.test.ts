import fs from 'fs'
import os from 'os'
import path from 'path'
import { copyPublication } from '../../scripts/core/publication'

let directory: string
beforeEach(() => { directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ott34-publication-')) })
afterEach(() => { fs.rmSync(directory, { recursive: true, force: true }) })

function fixture() {
  const source = path.join(directory, 'artifact')
  const website = path.join(directory, 'website')
  fs.mkdirSync(source)
  fs.mkdirSync(path.join(website, 'iptv', 'api'), { recursive: true })
  fs.mkdirSync(path.join(website, 'chem'))
  fs.writeFileSync(path.join(website, 'index.html'), 'Home')
  fs.writeFileSync(path.join(website, 'chem', 'index.html'), 'Chemistry')
  fs.writeFileSync(path.join(website, 'iptv', 'stale.m3u'), 'Old playlist')
  fs.writeFileSync(path.join(source, 'index.m3u'), '#EXTM3U\n#EXTINF:-1,Channel\nhttps://example.com/live.m3u8\n')
  fs.writeFileSync(path.join(source, 'version.json'), JSON.stringify({ verification: { passed_entries: 1 } }))
  return { source, website }
}

it('replaces only iptv and preserves the website root and other projects', () => {
  const { source, website } = fixture()
  expect(copyPublication(source, website)).toBe('iptv')
  expect(fs.existsSync(path.join(website, 'iptv', 'stale.m3u'))).toBe(false)
  expect(fs.readFileSync(path.join(website, 'index.html'), 'utf8')).toBe('Home')
  expect(fs.readFileSync(path.join(website, 'chem', 'index.html'), 'utf8')).toBe('Chemistry')
  expect(fs.readFileSync(path.join(website, 'iptv', 'index.m3u'), 'utf8')).toContain('https://example.com/live.m3u8')
})

it('publishes API-only changes under iptv/api without removing playlists', () => {
  const { source, website } = fixture()
  fs.writeFileSync(path.join(source, 'streams.json'), JSON.stringify([{ url: 'https://example.com/live.m3u8' }]))
  expect(copyPublication(source, website, true)).toBe(path.join('iptv', 'api'))
  expect(fs.readFileSync(path.join(website, 'iptv', 'stale.m3u'), 'utf8')).toBe('Old playlist')
  expect(fs.existsSync(path.join(website, 'iptv', 'api', 'streams.json'))).toBe(true)
  expect(fs.existsSync(path.join(website, 'api'))).toBe(false)
})

it('rejects empty artifacts before changing the existing publication', () => {
  const { source, website } = fixture()
  fs.writeFileSync(path.join(source, 'index.m3u'), '#EXTM3U\n')
  expect(() => copyPublication(source, website)).toThrow('empty or invalid')
  expect(fs.readFileSync(path.join(website, 'iptv', 'stale.m3u'), 'utf8')).toBe('Old playlist')
})
