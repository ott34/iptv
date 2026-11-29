import fs from 'fs'
import path from 'path'
import { Storage } from '@freearhey/core'
import { PlaylistParser } from '../../core'
import { DATA_DIR, STREAMS_DIR } from '../../constants'
import { generateChannelId } from '../../core/channelId'
import { Stream } from '../../models'

async function main() {
  const data = new Storage(DATA_DIR)
  const blocklist: { channel: string }[] = await data.json('blocklist.json')
  const blocked = new Set(blocklist.map(entry => entry.channel.toLowerCase()))
  const storage = new Storage(STREAMS_DIR)
  const parser = new PlaylistParser({ storage })
  const streams = await parser.parse(await storage.list('**/*.m3u'))
  const candidates = streams.all().filter((stream: Stream) => {
    const country = path.basename(stream.filepath).slice(0, 2)
    return !blocked.has(stream.channel.toLowerCase()) &&
      !blocked.has(generateChannelId(stream.name, country).toLowerCase())
  }).map((stream: Stream) => ({
    file: path.basename(stream.filepath),
    url: stream.url,
    user_agent: stream.userAgent,
    referrer: stream.httpReferrer,
    stanza: stream.toString({ public: false })
  }))
  const filename = process.env.PROBE_INPUT || 'temp/publish/candidates.json'
  fs.mkdirSync(path.dirname(filename), { recursive: true })
  fs.writeFileSync(filename, JSON.stringify(candidates))
  console.log(`Prepared ${candidates.length} candidates; excluded ${streams.count() - candidates.length} blocklisted entries`)
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
