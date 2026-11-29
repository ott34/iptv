import fs from 'fs'
import path from 'path'
import { execFileSync } from 'child_process'
import { PUBLIC_DIR, LOGS_DIR } from '../../constants'

try {
  const streams = process.env.VERIFIED_STREAMS_DIR || 'temp/publish/streams'
  if (!fs.existsSync(path.join(streams, '.verified-streams'))) {
    throw new Error('Run playlist:probe before generating a verified release')
  }
  const publicDirectory = path.resolve(PUBLIC_DIR)
  if (publicDirectory === process.cwd() || publicDirectory === path.parse(publicDirectory).root ||
    publicDirectory === path.resolve('streams') || publicDirectory === path.resolve(streams)) {
    throw new Error('Public build directory must be separate from source and verified playlists')
  }
  const run = (script: string, verified = true) => execFileSync('npm', ['run', script], {
    stdio: 'inherit', env: { ...process.env, ...(verified ? { STREAMS_DIR: streams } : {}) }
  })
  run('playlist:validate')
  fs.rmSync(PUBLIC_DIR, { recursive: true, force: true })
  fs.mkdirSync(PUBLIC_DIR, { recursive: true })
  fs.mkdirSync(LOGS_DIR, { recursive: true })
  run('playlist:generate')
  run('api:generate')
  run('readme:update', false)
  run('publish:prepare', false)
} catch (error) {
  console.error(error)
  process.exitCode = 1
}
