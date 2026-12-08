/**
 * Паттерн номера сцены для regex.
 * Классика: 1, 12, 1-9 (сериал-сцена).
 * Расширенная нумерация: 1-9-А, 1-9-G, 1-9 (бывш), 1.a — буквы, литеры и пометки в скобках.
 */
/**
 * Грязная реальность: «1-2 4 -1» (пробелы), «1-14 + 1-15» (комбинированный),
 * «14-42-БОБ», «1.a» — сегмент через -/+ любые букво-цифры, либо пробел+цифры.
 */
export const SCENE_NUMBER = '[0-9]+(?:\\s*[-+]\\s*[0-9A-Za-zА-Яа-яЁё]+|\\s+[0-9]+)*(?:\\.[A-Za-zА-Яа-яЁё]+)?(?:\\s*\\([^)]*\\))?'

/**
 * T-340/T-341: следующий номер сцены с сохранением формы —
 * «1-5»→«1-6», «5-А»→«5-Б» (литера), «14-16-ФБ»→«14-17-ФБ»,
 * «1.a»→«1.b». Инкрементится последний числовой сегмент;
 * суффикс-литера из одной буквы инкрементится как буква.
 */
export function bumpSceneNumber(num: string, offset = 1): string {
  const m = num.match(/^(.*\D)?(\d+)(\D*)$/)
  if (!m) return num
  const prefix = m[1] || ''
  const digits = m[2] || ''
  const suffix = m[3] || ''
  const lit = suffix.match(/^([-+.])([А-ЯA-ZА-Яа-яёA-Za-z])$/)
  if (lit) {
    const ch = lit[2]
    const lower = ch === ch.toLowerCase() && ch !== ch.toUpperCase()
    const code = (lower ? ch.toUpperCase() : ch).charCodeAt(0)
    const isUpperAlpha = (code >= 65 && code <= 90) || (code >= 0x410 && code <= 0x42f)
    if (isUpperAlpha) {
      let next = String.fromCharCode(code + offset)
      if (lower) next = next.toLowerCase()
      return `${prefix}${digits}${lit[1]}${next}`
    }
  }
  return `${prefix}${parseInt(digits, 10) + offset}${suffix}`
}
