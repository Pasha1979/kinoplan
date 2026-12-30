// Проход 2: кнопки с hover:brightness-* на прозрачном фоне реагируют незаметно →
// заменяем на kp-hover (стандарт: оранжевая рамка+фон+текст). Цветной фон или
// акцентный цвет текста → оставляем brightness (свой цвет светлеет).
import fs from 'fs'
import path from 'path'

const roots = ['src/pages/Script', 'src/components']
const files = []
const walk = (d) => {
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f)
    if (fs.statSync(p).isDirectory()) walk(p)
    else if (f.endsWith('.tsx') && !f.includes('.test.') && !f.includes('.stories.')) files.push(p)
  }
}
roots.forEach(walk)

const ACCENT_HEX = /#(ef4444|dc2626|f87171|22c55e|10b981|34d399|059669|3b82f6|60a5fa|2563eb|818cf8|6366f1|f97316|fb923c|f59e0b|eab308|ca8a04|a78bfa|8b5cf6|ec4899|f43f5e|14b8a6|06b6d4|0891b2)/i
let touched = 0
const report = []

for (const file of files) {
  const lines = fs.readFileSync(file, 'utf8').split('\n')
  let changed = false
  for (let i = 0; i < lines.length; i++) {
    if (!/hover:brightness/.test(lines[i])) continue
    // элемент мог начаться раньше — найдём начало: ближайшая строка с '<button'/'<' выше
    let start = i
    while (start > 0 && !/<(button|div|a)\b/.test(lines[start])) start--
    let end = i
    while (end < Math.min(i + 12, lines.length - 1) && !lines[end].replace(/=>/g, '').includes('>')) end++
    const block = lines.slice(start, end + 1).join('\n')
    if (/kp-hover/.test(block)) continue

    // цветной фон? background: <строка НЕ none/transparent/undefined> без '?'
    const bgMatch = block.match(/background(?:Color)?:\s*([^,}\n]+)/)
    let coloredBg = false
    if (bgMatch) {
      const v = bgMatch[1].trim()
      coloredBg = !/^(?:'|")?(none|transparent|undefined)\b/.test(v) && !v.includes('?')
      // тернарный: если все ветки transparent/none — не цветной; если есть цвет — считаем цветным
      if (v.includes('?')) coloredBg = /rgba?\(|#[0-9a-fA-F]{3,}/.test(v) && !/'transparent'|'none'/.test(v)
    }
    const colorVals = [...block.matchAll(/color:\s*['"`]([^'"`]+)['"`]/g)].map((m) => m[1])
    const accentText = colorVals.some((c) => ACCENT_HEX.test(c))
    if (coloredBg || accentText) continue

    // ghost → заменить brightness на kp-hover
    const newBlock = block.replace(/hover:brightness-\d+/g, 'kp-hover')
    const newLines = newBlock.split('\n')
    lines.splice(start, end - start + 1, ...newLines)
    i += newLines.length - (end - start + 1)
    changed = true
    report.push(`${file.replace(/.*src./, 'src/')}:${start + 1}`)
  }
  if (changed) {
    fs.writeFileSync(file, lines.join('\n'))
    touched++
  }
}
console.log(`Файлов: ${touched}`)
console.log(report.join('\n'))
