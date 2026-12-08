#!/usr/bin/env node
/**
 * lint:check — baseline-гейт против роста eslint-ошибок.
 *
 * Считает количество error-сообщений (severity=2) по каждому файлу
 * и сравнивает со scripts/lint-baseline.json. Падает, если:
 *  - в каком-то файле ошибок БОЛЬШЕ, чем в baseline
 *  - в новом файле (нет в baseline) есть хоть одна ошибка
 *
 * Старый долг не трогаем — запрещаем только рост. Warnings не считаем.
 * После осознанной чистки обновить baseline: node scripts/check-lint.mjs --update
 */
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = process.cwd()
const BASELINE_PATH = join(ROOT, 'scripts', 'lint-baseline.json')
const UPDATE = process.argv.includes('--update')

function lintReport() {
  // eslint возвращает exit 1 при наличии ошибок — JSON всё равно в stdout
  // eslint напрямую через node — кроссплатформенно, без shell
  const eslintBin = join(ROOT, 'node_modules', 'eslint', 'bin', 'eslint.js')
  const res = spawnSync(process.execPath, [eslintBin, 'src', '--format', 'json'], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
  if (res.error) throw res.error
  if (!res.stdout) {
    console.error(res.stderr || 'eslint не вернул отчёт')
    process.exit(1)
  }
  return JSON.parse(res.stdout)
}

const report = lintReport()
const counts = {}
for (const f of report) {
  const rel = relative(ROOT, f.filePath).replace(/\\/g, '/')
  const errors = f.messages.filter((m) => m.severity === 2).length
  if (errors > 0) counts[rel] = errors
}

if (UPDATE) {
  writeFileSync(BASELINE_PATH, JSON.stringify(counts, null, 2) + '\n')
  const total = Object.values(counts).reduce((a, b) => a + b, 0)
  console.log(`✅ lint-baseline обновлён: ${Object.keys(counts).length} файлов, ${total} ошибок`)
  process.exit(0)
}

if (!existsSync(BASELINE_PATH)) {
  console.error('❌ scripts/lint-baseline.json отсутствует — запусти: node scripts/check-lint.mjs --update')
  process.exit(1)
}
const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8'))

const violations = []
for (const [file, n] of Object.entries(counts)) {
  const base = baseline[file] ?? 0
  if (n > base) violations.push(`  ${file}: ${base} → ${n} (+${n - base})`)
}

const totalNow = Object.values(counts).reduce((a, b) => a + b, 0)
const totalBase = Object.values(baseline).reduce((a, b) => a + b, 0)

if (violations.length) {
  console.error(`❌ lint:check — новые eslint-ошибки (${totalNow} всего, baseline ${totalBase}):`)
  violations.forEach((v) => console.error(v))
  console.error('Исправь ошибки или (если осознанно) обнови baseline: node scripts/check-lint.mjs --update')
  process.exit(1)
}

console.log(`✅ lint:check — роста ошибок нет (${totalNow} ошибок, baseline ${totalBase}; долг можно уменьшать, не увеличивать)`)
