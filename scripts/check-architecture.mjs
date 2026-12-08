// check-architecture (T-15, R-30): арх-контроль — React → сервисы, не в обход.
// Запреты document/window/console/localStorage — только для src/store, src/services, src/hooks.
// console.error/console.warn — разрешены. Обращения к DOM/storage — через src/utils/env.ts.
// Запуск: npm run arch:check (node, кроссплатформенно; замена сломанного check-architecture.ps1).
import { readdirSync, readFileSync, statSync } from 'fs'
import { join, relative, sep } from 'path'

const SRC = new URL('../src', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const STRICT_DIRS = ['store', 'services', 'hooks']
// env.ts — сама абстракция; adapters/ — слой прямых API; тесты могут трогать DOM
const EXCLUDE = [/env\.ts$/, /[\\/]adapters[\\/]/, /\.test\.[tj]sx?$/, /\.spec\.[tj]sx?$/]
// Файлы-абстракции: их назначение — прямой доступ к DOM/storage
const ALLOWLIST = [/services[\\/]storageService\.ts$/, /services[\\/]pageCounter\.ts$/]
// T-328: расширено — localStorage.* целиком (length/key обходили старый regex),
// DOMParser/navigator/sessionStorage — тоже прямые API, только через env.ts/adapters
const BANNED = [
  /localStorage\./,
  /sessionStorage\./,
  /DOMParser/,
  /navigator\./,
  /window\./,
  /document\./,
  /console\.(log|info)/,
]

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) yield* walk(p)
    else if (/\.tsx?$/.test(name)) yield p
  }
}

const violations = []
for (const dir of STRICT_DIRS) {
  const root = join(SRC, dir)
  let files
  try { files = [...walk(root)] } catch { continue }
  for (const file of files) {
    const rel = relative(SRC, file).split(sep).join('/')
    if (EXCLUDE.some((re) => re.test(file)) || ALLOWLIST.some((re) => re.test(file))) continue
    const lines = readFileSync(file, 'utf8').split('\n')
    lines.forEach((line, i) => {
      for (const re of BANNED) {
        if (re.test(line)) violations.push(`src/${rel}:${i + 1} — ${re.source}`)
      }
    })
  }
}

if (violations.length) {
  console.error(`❌ ARCHITECTURE VIOLATIONS (${violations.length}):`)
  violations.forEach((v) => console.error(`  ${v}`))
  console.error('  Обращения к window/document/localStorage — через src/utils/env.ts (R-30)')
  process.exit(1)
}
console.log('✅ check-architecture: нарушений нет (store/services/hooks чисты)')
