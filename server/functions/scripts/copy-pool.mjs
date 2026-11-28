// Copy the card pool index into the functions folder before every build, so it is deployed with the functions
// (only server/functions is uploaded; the web folder is not). Built by web/scripts/build-index.mjs from the pipeline's
// export; run `npm run dev` (or `node scripts/build-index.mjs`) in web/ first.
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs'

const src = new URL('../../../web/public/data/index.json', import.meta.url)
const dir = new URL('../pool/', import.meta.url)
if (!existsSync(src)) {
  console.error('web/public/data/index.json is missing: run `node scripts/build-index.mjs` in web/ first')
  process.exit(1)
}
mkdirSync(dir, { recursive: true })
copyFileSync(src, new URL('index.json', dir))
console.log(`card pool copied (${(statSync(src).size / 1048576).toFixed(1)} MB)`)
