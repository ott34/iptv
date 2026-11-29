import fs from 'fs'
import os from 'os'
import path from 'path'
import { Logger, Storage } from '@freearhey/core'
import { ApiClient } from '../../scripts/core/apiClient'

it('resolves download only after the JSON file has been saved', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'iptv-api-client-'))
  const client = new ApiClient({ logger: new Logger({ disabled: true }) })
  client.storage = new Storage(directory)
  client.client.defaults.adapter = async config => {
    await new Promise(resolve => setTimeout(resolve, 10))
    return { data: [{ id: 'TV.us' }], status: 200, statusText: 'OK', headers: {}, config }
  }
  try {
    await client.download('channels.json')
    expect(JSON.parse(fs.readFileSync(path.join(directory, 'channels.json'), 'utf8'))).toEqual([{ id: 'TV.us' }])
  } finally {
    client.progressBar.stop()
    fs.rmSync(directory, { recursive: true, force: true })
  }
})
