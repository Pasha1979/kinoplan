// Проход 3: JS-ховеры onMouseEnter/onMouseLeave (старый серый стандарт) → CSS-классы.
// Восстановление 'transparent'/серого → kp-hover(-icon); цветного фона → brightness-110.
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

const report = []

for (const file of files) {
  const src = fs.readFileSync(file, 'utf8')
  const lines = src.split('\n')
  const out = []
  let changed = false
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    if (!/onMouseEnter/.test(l)) { out.push(l); continue }
    const next = lines[i + 1] ?? ''
    const pair = l + '\n' + next
    // пара onMouseEnter+onMouseLeave на соседних строках, только background
    if (!/onMouseLeave/.test(next) || !/style\.background/.test(pair)) { out.push(l); continue }
    const restoresNeutral = /=\s*['"`](transparent|none)['"`]/.test(next) || /isDark \? 'rgba\(255,255,255,0\.0?8?\)'/.test(next) || /'#f3f4f6'|'#f0f0f0'|'#e5e5e5'/.test(next)
    // найти кнопку: скан назад до '<button'
    let start = out.length - 1
    while (start >= 0 && !/<button/.test(out[start]) && out.length - start < 14) start--
    const block = start >= 0 ? out.slice(start).join('\n') : ''
    const clsMatch = block.match(/className=\{?`?['"`]([^'"`}]*)/)
    const cls = clsMatch ? clsMatch[1] : ''
    const isIconish = !/rounded-(lg|xl|md)/.test(cls) || (/^w-7|^w-8|^w-9|^h-7|^h-8/.test(cls) && !/px-[2-9]/.test(cls)) || /justify-center/.test(cls) && /w-\d h-\d/.test(cls) && !/px-/.test(cls)
    const add = restoresNeutral ? (isIconish ? 'kp-hover-icon' : 'kp-hover') : 'hover:brightness-110'
    // убрать две строки-хендлера; добавить класс к className в уже записанном выводе
    if (!/kp-hover|hover:brightness/.test(block)) {
      for (let j = out.length - 1; j >= Math.max(0, out.length - 14); j--) {
        if (/className="[^"]*"/.test(out[j])) { out[j] = out[j].replace(/className="([^"]*)"/, (m, c) => `className="${c} ${add}${/transition/.test(c) ? '' : ' transition-all'}"`); break }
        if (/className='[^']*'/.test(out[j])) { out[j] = out[j].replace(/className='([^']*)'/, (m, c) => `className='${c} ${add}${/transition/.test(c) ? '' : ' transition-all'}'`); break }
        if (/className=\{`[^`]*`\}/.test(out[j])) { out[j] = out[j].replace(/className=\{`([^`]*)`\}/, (m, c) => `className={\`${c} ${add}\`}`); break }
      }
      report.push(`${file.replace(/.*src./, 'src/')}:${i + 1} → ${add}`)
      changed = true
    }
    i++ // пропустить onMouseLeave
  }
  if (changed) fs.writeFileSync(file, out.join('\n'))
}
console.log(report.join('\n'))
console.log(`Изменено: ${report.length}`)
