// Fails the build when a word that belongs to development only got into a finished bundle:
//
//   node scripts/check-bundle.mjs <folder> <word> [<word>...]
//
// The harness (src/harness) and the phone's test fixtures are never meant to ship, and nothing in the
// app imports them - but one stray import would pull a whole page of fake conversations into the plugin
// without a single error. So every file of the build is read, case-insensitively, the way the build used
// to do it with `! grep -rqil`.
//
// Node rather than grep because the build runs on Windows too, and there it goes through cmd.exe, which
// has neither grep nor the `!` that turned its answer around: `pnpm build` failed there even when Vite had
// built everything, and with it the Gradle task that builds the plugin.

import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const [folder, ...words] = process.argv.slice(2)

if (!folder || words.length === 0) {
  console.error('usage: node scripts/check-bundle.mjs <folder> <word> [<word>...]')
  process.exit(2)
}

const filesIn = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesIn(join(dir, entry.name)) : [join(dir, entry.name)],
  )

// Bytes read as latin1 keep one character per byte, so a word is found in a font or an image the same
// way grep would find it there, and nothing in the file can fail to decode.
const sought = words.map((word) => word.toLowerCase())
const leaks = filesIn(folder).flatMap((file) => {
  const text = readFileSync(file, 'latin1').toLowerCase()
  return sought.filter((word) => text.includes(word)).map((word) => `${relative(folder, file)}: ${word}`)
})

if (leaks.length > 0) {
  console.error(`Development-only code got into ${folder}:`)
  for (const leak of leaks) console.error(`  ${leak}`)
  process.exit(1)
}
