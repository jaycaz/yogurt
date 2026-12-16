// Local build for one Mac, without the release toolchain: takes an installed Yogurt.app of the same version as this
// checkout, swaps in this checkout's out/ (scripts/build-js-only.sh) and the yogurt-mac helper (resources/bin), fixes the
// asar integrity hash in Info.plist, and signs the copy ad hoc. The other helpers (whisper, parakeet, audio) are kept.
//   node scripts/local-mac-app.mjs [/Applications/Yogurt.app] [dist-local/Yogurt.app]
// A new signature means macOS asks again for Accessibility, Microphone and the other permissions once
// (`tccutil reset Accessibility so.yogurt.app` clears a stale Accessibility entry).
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const asar = require('@electron/asar')
const app = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const from = resolve(process.argv[2] ?? '/Applications/Yogurt.app')
const to = resolve(process.argv[3] ?? join(app, 'dist-local', 'Yogurt.app'))
const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit' })

const version = JSON.parse(readFileSync(join(app, 'package.json'), 'utf8')).version
const installed = execFileSync('/usr/bin/defaults', ['read', join(from, 'Contents', 'Info.plist'), 'CFBundleShortVersionString']).toString().trim()
if (installed !== version) throw new Error(`${from} is ${installed}, this checkout is ${version}: check out v${installed} first`)
for (const need of [join(app, 'out', 'main'), join(app, 'resources', 'bin', 'yogurt-mac')]) if (!existsSync(need)) throw new Error(`missing ${need}`)

rmSync(to, { recursive: true, force: true })
mkdirSync(dirname(to), { recursive: true })
run('/usr/bin/ditto', [from, to])
const res = join(to, 'Contents', 'Resources')

// app.asar: the installed files with out/ replaced, unpacked parts as electron-builder.yml's asarUnpack (plus native
// addons, which electron-builder unpacks on its own)
const work = join(tmpdir(), `yogurt-asar-${process.pid}`)
rmSync(work, { recursive: true, force: true })
asar.extractAll(join(res, 'app.asar'), work)
rmSync(join(work, 'out'), { recursive: true, force: true })
cpSync(join(app, 'out'), join(work, 'out'), { recursive: true })
rmSync(join(res, 'app.asar'))
rmSync(join(res, 'app.asar.unpacked'), { recursive: true, force: true })
await asar.createPackageWithOptions(work, join(res, 'app.asar'), {
  unpack: '{**/*.node,**/node_modules/node-llama-cpp/**,**/node_modules/@node-llama-cpp/**,**/node_modules/sherpa-onnx-node/**,**/node_modules/sherpa-onnx-*/**}',
})
rmSync(work, { recursive: true, force: true })

// Electron checks the archive's header against this hash before it loads anything
const { headerString } = asar.getRawHeader(join(res, 'app.asar'))
const hash = createHash('sha256').update(headerString).digest('hex')
run('/usr/libexec/PlistBuddy', ['-c', `Set :ElectronAsarIntegrity:Resources/app.asar:hash ${hash}`, join(to, 'Contents', 'Info.plist')])

cpSync(join(app, 'resources', 'bin', 'yogurt-mac'), join(res, 'bin', 'yogurt-mac'))

// Signed with this Mac's Apple Development certificate when it has one, so the designated requirement stays the same
// from one build to the next and macOS keeps the Accessibility grant (an ad hoc signature is a new app to it each time,
// and a stale grant shows as on in System Settings while the app is refused). Ad hoc otherwise. No hardened runtime.
const identity = execFileSync('/usr/bin/security', ['find-identity', '-p', 'codesigning', '-v']).toString()
  .match(/\) ([0-9A-F]{40}) "Apple Development/)?.[1] ?? '-'
run('/usr/bin/codesign', ['--force', '--deep', '--sign', identity, to])
run('/usr/bin/codesign', ['--verify', '--deep', '--strict', to])
console.log(`built ${to} (asar ${hash.slice(0, 12)})`)
