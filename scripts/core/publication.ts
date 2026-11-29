import fs from 'fs'
import path from 'path'

export const PUBLICATION_REPOSITORY = 'ott34/ott34.github.io'
export const PUBLICATION_BRANCH = 'main'
export const PUBLICATION_FOLDER = 'iptv'

export function copyPublication(source: string, checkout: string, apiOnly = false) {
  const artifact = path.resolve(source)
  const root = path.resolve(checkout)
  const target = path.join(root, PUBLICATION_FOLDER, ...(apiOnly ? ['api'] : []))
  if (artifact === target || artifact.startsWith(`${target}${path.sep}`)) {
    throw new Error('Publication artifacts must be outside the destination folder')
  }
  if (apiOnly) {
    const streams = JSON.parse(fs.readFileSync(path.join(artifact, 'streams.json'), 'utf8'))
    if (!Array.isArray(streams) || !streams.length) throw new Error('API artifact is empty')
  } else {
    const index = fs.readFileSync(path.join(artifact, 'index.m3u'), 'utf8')
    if (!index.startsWith('#EXTM3U\n') || !index.includes('#EXTINF:')) {
      throw new Error('Playlist artifact is empty or invalid')
    }
    const version = JSON.parse(fs.readFileSync(path.join(artifact, 'version.json'), 'utf8'))
    if (!version.verification?.passed_entries) throw new Error('Verified release metadata is required')
  }
  fs.rmSync(target, { recursive: true, force: true })
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.cpSync(artifact, target, { recursive: true })
  return path.relative(root, target)
}
