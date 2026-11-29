import { Logger, Storage } from '@freearhey/core'
import { ApiClient } from '../../core'
import { DATA_DIR } from '../../constants'
import { enrichChannels } from '../../core/channelMetadata'

async function main() {
  const logger = new Logger()
  const client = new ApiClient({ logger })

  const requests = [
    client.download('blocklist.json'),
    client.download('categories.json'),
    client.download('channels.json'),
    client.download('countries.json'),
    client.download('feeds.json'),
    client.download('languages.json'),
    client.download('regions.json'),
    client.download('subdivisions.json')
  ]

  try {
    await Promise.all(requests)
  } finally {
    client.progressBar.stop()
  }
  const storage = new Storage(DATA_DIR)
  const channels = enrichChannels(await storage.json('channels.json'), await storage.json('feeds.json'))
  await storage.save('channels.json', JSON.stringify(channels))
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
