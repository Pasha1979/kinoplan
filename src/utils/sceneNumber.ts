/**
 * Паттерн номера сцены для regex.
 * Классика: 1, 12, 1-9 (сериал-сцена).
 * Расширенная нумерация: 1-9-А, 1-9-G, 1-9 (бывш), 1.a — буквы, литеры и пометки в скобках.
 */
/**
 * Грязная реальность: «1-2 4 -1» (пробелы), «1-14 + 1-15» (комбинированный),
 * «14-42-БОБ», «1.a» — сегмент через -/+ любые букво-цифры, либо пробел+цифры.
 */
import { LETTERS, letterAt } from './sceneNumbering'

export const SCENE_NUMBER = '[0-9]+(?:\\s*[-+]\\s*[0-9A-Za-zА-Яа-яЁё]+|\\s+[0-9]+)*(?:\\.[A-Za-zА-Яа-яЁё]+)?(?:\\s*\\([^)]*\\))?'

/**
 * T-340/T-341: следующий номер сцены с сохранением формы —
 * «1-5»→«1-6», «5-А»→«5-Б» (литера), «14-16-ФБ»→«14-17-ФБ»,
 * «1.a»→«1.b». Инкрементится последний числовой сегмент;
 * суффикс-литера из одной буквы инкрементится как буква.
 */
// Следующая литера по каноническому алфавиту сцен (LETTERS без Й/О/Ъ/Ы/Ь).
// Переполнение — «А2», как letterAt в sceneNumbering. Регистр сохраняется.
const LATIN = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
function bumpLetter(ch: string): string | null {
  const up = ch.toUpperCase()
  const lower = ch !== up
  let next: string | null = null
  const ci = LETTERS.indexOf(up)
  if (ci >= 0) next = ci + 1 < LETTERS.length ? LETTERS[ci + 1] : `${LETTERS[0]}2`
  else {
    const li = LATIN.indexOf(up)
    if (li >= 0) next = li + 1 < LATIN.length ? LATIN[li + 1] : `${LATIN[0]}2`
  }
  if (!next) return null
  return lower ? next.toLowerCase() : next
}

export function bumpSceneNumber(num: string, offset = 1): string {
  const m = num.match(/^(.*\D)?(\d+)(\D*)$/)
  if (!m) return num
  const prefix = m[1] || ''
  const digits = m[2] || ''
  const suffix = m[3] || ''
  const lit = suffix.match(/^([-+.])([А-ЯA-ZА-Яа-яёA-Za-z])$/)
  if (lit) {
    // offset>1 для литер — редкость; идём по алфавиту offset раз
    let cur = lit[2]
    for (let i = 0; i < offset; i++) {
      const n = bumpLetter(cur)
      if (!n) break
      cur = n
    }
    if (cur !== lit[2]) return `${prefix}${digits}${lit[1]}${cur}`
  }
  return `${prefix}${parseInt(digits, 10) + offset}${suffix}`
}

/**
 * T-345: номер для вставленной сцены при коллизии — литерный вариант
 * предыдущей сцены: «2» → «2-А», «2-А» → «2-Б», «1-5» → «1-5-А».
 * Канон доп.сцен в сценаристике: 2, 2-А, 2-Б, 3 — не требует
 * перенумерации остальных шапок. Флеш-суффиксы (-ФБ/-ФФ) и пометки
 * «(бывш)» не считаются литерой. taken — upper-case номера всех шапок.
 */
export function literaVariantNumber(num: string, taken: Set<string>): string | null {
  const noteM = num.match(/\s*\([^)]*\)\s*$/)
  const note = noteM?.[0] ?? ''
  let core = note ? num.slice(0, num.length - note.length) : num
  const varM = core.match(/-([А-ЯA-ZЁ]+\d*)$/)
  if (varM && !/^(ФБ|ФФ|FB|FF)$/i.test(varM[1])) {
    core = core.slice(0, core.length - varM[0].length)
  }
  for (let i = 0; i < LETTERS.length * 3; i++) {
    const cand = `${core}-${letterAt(i)}${note}`
    if (!taken.has(cand.toUpperCase())) return cand
  }
  return null
}
