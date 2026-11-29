import fs from 'fs'
import os from 'os'
import path from 'path'
import { execFileSync } from 'child_process'
import { program } from 'commander'
import { API_DIR, PUBLIC_DIR } from '../../constants'
import { copyPublication, PUBLICATION_BRANCH, PUBLICATION_REPOSITORY } from '../../core/publication'

program.option('--api-only', 'Publish only the generated API data')
  .option('--dry-run', 'Prepare and show the publication diff without committing or pushing')
  .parse(process.argv)

function main() {
  const options = program.opts()
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'ott34-publish-'))
  try {
    const checkout = path.join(temporary, 'website')
    execFileSync('git', ['clone', '--depth', '1', '--single-branch', '--branch', PUBLICATION_BRANCH,
      `git@github.com:${PUBLICATION_REPOSITORY}.git`, checkout], { stdio: 'inherit' })
    const git = (args: string[]) => execFileSync('git', ['-C', checkout, ...args], { encoding: 'utf8' })
    const relativeTarget = copyPublication(options.apiOnly ? API_DIR : PUBLIC_DIR, checkout, options.apiOnly)
    git(['add', '--', relativeTarget])
    console.log(git(['diff', '--cached', '--stat']))
    if (options.dryRun) return
    if (!git(['diff', '--cached', '--name-only']).trim()) return
    git(['config', 'user.name', 'ott34 IPTV automation'])
    git(['config', 'user.email', '41898282+github-actions[bot]@users.noreply.github.com'])
    git(['commit', '-m', 'Publish verified IPTV playlists'])
    execFileSync('git', ['-C', checkout, 'push', 'origin', `HEAD:${PUBLICATION_BRANCH}`], { stdio: 'inherit' })
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true })
  }
}

try {
  main()
} catch (error) {
  console.error(error)
  process.exitCode = 1
}
