// Одноразовый codemod: добавить ховер-стандарт кнопкам без реакции на курсор.
// Правило R-99: обычная → kp-hover · акцентная цветная → hover:brightness-110 ·
// голая иконка → kp-hover-icon. Пропускает hover:/kp-hover/hovCls/onMouseEnter/disabled.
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
  const src = fs.readFileSync(file, 'utf8')
  const lines = src.split('\n')
  let changed = false
  for (let i = 0; i < lines.length; i++) {
    if (!/<button(?![a-zA-Z-])/.test(lines[i])) continue
    // конец открывающего тега: первый '>' не из '=>' (макс 15 строк)
    let end = i
    while (end < Math.min(i + 15, lines.length - 1) && !lines[end].replace(/=>/g, '').includes('>')) end++
    const block = lines.slice(i, end + 1).join('\n')
    if (/hover:|kp-hover|hovCls|hovCardCls|onMouseEnter|onMouseOver|disabled/.test(block)) continue

    const clsMatch = block.match(/className=\{?`?['"`]([^'"`}]*)/)
    const cls = clsMatch ? clsMatch[1] : ''
    const hasColoredBg = /background(?:Color)?:/.test(block) && !/background(?:Color)?:\s*['"`]?(?:transparent|none|undefined)\b/.test(block)
    const colorVals = [...block.matchAll(/color:\s*['"`]([^'"`]+)['"`]/g)].map((m) => m[1])
    const hasAccentText = colorVals.some((c) => ACCENT_HEX.test(c))
    const isIconish = !/rounded/.test(cls) && !/p[xy]-[2-9]|p-[2-9]|px-1\.|py-1\.|w-7|w-8|h-7|h-8|p-1\.5/.test(cls)

    let add
    if (hasColoredBg || hasAccentText) add = 'hover:brightness-110'
    else if (isIconish) add = 'kp-hover-icon'
    else add = 'kp-hover'
    const needTransition = !/transition/.test(block) ? ' transition-all' : ''

    let newBlock = block
    if (/className="[^"]*"/.test(block)) {
      newBlock = block.replace(/className="([^"]*)"/, (m, c) => `className="${c} ${add}${needTransition}"`)
    } else if (/className='[^']*'/.test(block)) {
      newBlock = block.replace(/className='([^']*)'/, (m, c) => `className='${c} ${add}${needTransition}'`)
    } else if (/className=\{`[^`]*`\}/.test(block)) {
      newBlock = block.replace(/className=\{`([^`]*)`\}/, (m, c) => `className={\`${c} ${add}${needTransition}\`}`)
    } else {
      newBlock = block.replace(/<button/, `<button className="${add}${needTransition}"`)
    }
    const newLines = newBlock.split('\n')
    lines.splice(i, end - i + 1, ...newLines)
    i += newLines.length - 1
    changed = true
    report.push(`${file.replace(/.*src./, 'src/')}:${i + 1} → ${add}`)
  }
  if (changed) {
    fs.writeFileSync(file, lines.join('\n'))
    touched++
  }
}
console.log(`Файлов изменено: ${touched}`)
console.log(report.join('\n'))
