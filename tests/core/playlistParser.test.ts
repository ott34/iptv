import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { Storage } from '@freearhey/core'
import { PlaylistParser } from '../../scripts/core/playlistParser'

it('keeps RTMP entries, their playback headers, and neighboring HTTP entries', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'iptv-parser-'))
  try {
    fs.writeFileSync(
      path.join(directory, 'streams.m3u'),
      [
        '#EXTM3U',
        '#EXTINF:-1 tvg-id="First.us",First',
        'https://example.com/first.m3u8',
        '#EXTINF:-1 tvg-id="Second.us",Second',
        '#EXTVLCOPT:http-user-agent=Example Player',
        '#EXTVLCOPT:http-referrer=https://example.com/',
        'rtmp://example.com/live/second?auth_key=example',
        '#EXTINF:-1 tvg-id="Third.us",Third',
        'rtmp://example.com/live/third',
        '#EXTINF:-1 tvg-id="Fourth.us",Fourth',
        'https://example.com/fourth.m3u8',
        ''
      ].join('\n')
    )
    const parser = new PlaylistParser({ storage: new Storage(directory) })
    const streams = (await parser.parseFile('streams.m3u')).all()

    expect(streams.map(stream => [stream.channel, stream.name, stream.url])).toEqual([
      ['First.us', 'First', 'https://example.com/first.m3u8'],
      ['Second.us', 'Second', 'rtmp://example.com/live/second?auth_key=example'],
      ['Third.us', 'Third', 'rtmp://example.com/live/third'],
      ['Fourth.us', 'Fourth', 'https://example.com/fourth.m3u8']
    ])
    expect(streams[1].userAgent).toBe('Example Player')
    expect(streams[1].httpReferrer).toBe('https://example.com/')
    expect(streams[1].line).toBe(4)
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})
