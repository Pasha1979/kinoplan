/**
 * Умная перенумерация сцен с литерными вариантами.
 *
 * Правила:
 * - «Основные» сцены (без литеры) нумеруются подряд: 1-6, 1-7, 1-8…
 * - «Варианты» (1-9-А, 1-9-Б) сохраняют литеру и получают базу
 *   от ближайшей предыдущей основной сцены. Литеры уплотняются
 *   в порядке документа: А, Б, В… — если А освободилась, Б станет А.
 * - Пометки в скобках («(бывш)») сохраняются у любого номера.
 * - Вариант до первой основной сцены считается основной.
 * - T-326: авторские суффиксы и сложная нумерация НЕ уничтожаются:
 *   «-ФБ»/«-ФФ» (флешбек/форвард — storyDay читает их из номера),
 *   «.a»/«.б» литеры, «(бывш)» — перенумеровывается только числовое
 *   ядро, суффиксы приклеиваются обратно. «1-14 + 1-15» — сложный
 *   комбинированный номер, остаётся как есть; одиночное «1-14» в
 *   несерийном проекте — сериал-стиль, нормализуется (T-314).
 */

// Канонический литерный алфавит (T-301): экспортируется и в sceneOps —
// «дубль с литерой» и «перенумерация» обязаны давать одинаковые литеры
export const LETTERS = 'АБВГДЕЖЗИКЛМНПРСТУФХЦЧШЩЭЮЯ'
const NOTE_RE = /\s*\(([^)]*)\)\s*$/
const VARIANT_RE = /-([А-ЯA-ZЁ]+\d*)$/
// Флеш-суффикс в номере — маркер storyDay («14-16-ФБ»), не литерный вариант
const FLASH_RE = /-(ФБ|ФФ|FB|FF)$/i
// Литерный суффикс через точку: «1.a», «14-16.б»
const DOT_RE = /\.([A-Za-zА-Яа-яЁё]+)$/
// «1-14 + 1-15» — комбинированный номер (и в сериале). Одиночное «1-14»
// сложным НЕ считаем: в несерийном проекте это сериал-стиль, который
// T-314 нормализует в обычную нумерацию (тест sceneOps T-314)
const COMPLEX_PLUS_RE = /\+/

interface NumInfo {
  isVariant: boolean
  /** Собранный хвост для перенумерованного номера: «.a-ФБ (бывш)» */
  sfx: string
  /** Сложный авторский номер — возвращаем как есть, не трогаем */
  complex: boolean
}

function parseNum(num: string): NumInfo {
  const note = num.match(NOTE_RE)?.[1] ?? ''
  let core = num.replace(NOTE_RE, '')

  const flash = core.match(FLASH_RE)?.[1]
  if (flash) core = core.slice(0, core.length - flash.length - 1)

  const dot = core.match(DOT_RE)?.[0]
  if (dot) core = core.slice(0, core.length - dot.length)

  const complex = COMPLEX_PLUS_RE.test(core)
  const sfx = `${dot ?? ''}${flash ? `-${flash}` : ''}${note ? ` (${note})` : ''}`
  return { isVariant: !complex && VARIANT_RE.test(core), sfx, complex }
}

export function letterAt(i: number): string {
  const L = LETTERS.length
  return LETTERS[i % L] + (i >= L ? String(Math.floor(i / L) + 1) : '')
}

/**
 * Пересчитывает номера сцен после перестановки.
 * @param current текущие номера в порядке документа
 * @param isSerial серийный проект (номера «серия-сцена»)
 * @param episode номер серии
 */
export function renumberSceneNumbers(current: string[], isSerial: boolean, episode: number): string[] {
  const infos = current.map((n) => parseNum(n))
  // Вариант «сирота» (нет основной сцены перед ним) → считаем основным
  let seenPrimary = false
  const effective = infos.map((info) => {
    if (!info.isVariant) seenPrimary = true
    return info.isVariant && !seenPrimary ? { ...info, isVariant: false } : info
  })

  // Проход 1: основные сцены — подряд; сложные — verbatim
  let pi = 0
  const out = effective.map((info, i) => {
    if (info.complex) {
      return { num: current[i], base: current[i], isVariant: false as const, sfx: '' }
    }
    if (!info.isVariant) {
      pi++
      const base = isSerial ? `${episode}-${pi}` : `${pi}`
      return { num: `${base}${info.sfx}`, base, isVariant: false as const, sfx: info.sfx }
    }
    return { num: '', base: '', isVariant: true as const, sfx: info.sfx }
  })

  // Проход 2: варианты — база от предыдущей основной, литеры А,Б,В… по базе
  const counters = new Map<string, number>()
  let lastBase = ''
  for (const item of out) {
    if (!item.isVariant) {
      lastBase = item.base
      counters.set(lastBase, 0)
      continue
    }
    const idx = counters.get(lastBase) ?? 0
    counters.set(lastBase, idx + 1)
    item.num = `${lastBase}-${letterAt(idx)}${item.sfx}`
    item.base = lastBase
  }

  return out.map((o) => o.num)
}
