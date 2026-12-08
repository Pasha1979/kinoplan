/**
 * Парсит сырой текст сценария и превращает его в структурированные блоки.
 * Распознаёт: шапки сцен, персонажей, ремарки, диалоги, переходы, действия.
 *
 * Используется при вставке текста (paste) — чтобы пользователь мог скопировать
 * сценарий из Word/Google Docs и получить правильное форматирование.
 */

import { SCENE_NUMBER } from './sceneNumber'
import { NON_CHARACTER_WORDS } from './formatRules'

export type ScreenplayBlockType =
  | 'sceneHeader'
  | 'sceneCast'
  | 'sceneAction'
  | 'sceneCharacter'
  | 'sceneParenthetical'
  | 'sceneDialog'
  | 'sceneTransition'

export interface ScreenplayBlock {
  type: ScreenplayBlockType
  content: string
}

// T-284: все 9 типов шапки (добавлен ИНТ/ЭКСТ — мёртвая ветка экстрактора теперь живая)
const HEADER_PATTERN = new RegExp(`^(${SCENE_NUMBER}\\.\\s*)?(ИНТ\\.|ЭКСТ\\.|ИНТ-ЭКСТ\\.|ИНТ-НАТ\\.|ПАВ\\.|НАТ\\.|НАТ\\/ИНТ\\.|ИНТ\\/НАТ\\.|ИНТ\\/ЭКСТ\\.)`, 'i')

// T-325: «ЗАТЕМНЕНИЕ.» с точкой — тоже переход (точка в конце стандартна)
const TRANSITION_PATTERN = /^(РАССВЕТ|ЗАТЕМНЕНИЕ|ПЕРЕХОД|СМЕНА|CUT TO|FADE IN|FADE OUT|DISSOLVE TO)\.?$/i

/** T-325: строка с финальной пунктуацией — предложение/ремарка, не имя.
 *  Без этого CAPS-строка действия «МУЖЧИНА В ЧЁРНОМ.» становилась персонажем. */
const END_PUNCT_RE = /[.!?…:;]\s*$/
// Закрывающая кавычка на конце — реплика/действие, не продолжение шапки
const END_QUOTE_RE = /[»"']\s*$/

/** Проверяет, является ли строка именем персонажа */
function isCharacterName(line: string): boolean {
  const trimmed = line.trim()
  if (END_PUNCT_RE.test(trimmed)) return false
  // Допускаем расширения типа "РОМА (З.К.)" или "ОСИНА (V.O.)"
  const withoutExtension = trimmed.replace(/\s*\([^)]*\)$/, '')
  if (withoutExtension.length < 2 || withoutExtension.length > 30) return false
  // T-326: «ВЗРЫВ», «СИРЕНА» — акценты действия, не имена (как в smartFormat)
  if (NON_CHARACTER_WORDS.has(withoutExtension.toUpperCase())) return false
  // Только заглавные буквы, пробелы, дефисы, апострофы (с допуском расширения)
  return /^[А-ЯЁA-Z\s\-'']+$/.test(withoutExtension) && /[А-ЯЁA-Z]/.test(withoutExtension)
}

/** Проверяет, является ли строка списком действующих лиц (заглавные + запятые) */
function isCastLine(line: string): boolean {
  const trimmed = line.trim()
  if (END_PUNCT_RE.test(trimmed)) return false
  // Расширения (З.К.) в конце одного из имён
  const withoutExtension = trimmed.replace(/\s*\([^)]*\)$/, '')
  if (withoutExtension.length < 2) return false
  // Заглавные буквы, пробелы, дефисы, апострофы, запятые
  return /^[А-ЯЁA-Z\s\-',]+$/.test(withoutExtension) && /[А-ЯЁA-Z]/.test(withoutExtension)
}

/** T-326: строка целиком из «звуковых» слов («ВЗРЫВ», «СИРЕНА») — не состав */
function isNonCharacterLine(line: string): boolean {
  const tokens = line.trim()
    .split(/[,;]+/)
    .map((t) => t.trim().replace(/\s*\([^)]*\)$/, ''))
    .filter(Boolean)
  return tokens.length > 0 && tokens.every((t) => NON_CHARACTER_WORDS.has(t.toUpperCase()))
}

/** Проверяет, является ли строка ремаркой */
function isParenthetical(line: string): boolean {
  const trimmed = line.trim()
  return /^\([^)]*\)$/.test(trimmed)
}

/** Проверяет, является ли строка шапкой сцены */
function isSceneHeader(line: string): boolean {
  return HEADER_PATTERN.test(line.trim())
}

/** Проверяет, является ли строка переходом */
function isTransition(line: string): boolean {
  return TRANSITION_PATTERN.test(line.trim())
}

/**
 * Главная функция парсинга.
 * Разбивает текст на строки, анализирует контекст, определяет тип каждого блока.
 */
export function parseScreenplayText(text: string): ScreenplayBlock[] {
  if (!text || !text.trim()) return []

  // Нормализуем переносы строк
  const rawLines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')

  const blocks: ScreenplayBlock[] = []
  let currentActionLines: string[] = []
  let prevType: ScreenplayBlockType | null = null
  // Тип последнего значимого блока — НЕ сбрасывается пустой строкой.
  // Word разделяет персонажа и диалог пустой строкой; отступы строк —
  // главный сигнал, что сдвинутый текст всё ещё диалог
  let lastSigType: ScreenplayBlockType | null = null
  const DIALOG_INDENT = 8

  const flushAction = () => {
    if (currentActionLines.length > 0) {
      blocks.push({
        type: 'sceneAction',
        content: currentActionLines.join('\n'),
      })
      currentActionLines = []
      lastSigType = 'sceneAction'
    }
  }

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i]
    const trimmed = line.trim()

    // Пустая строка — разделитель блоков
    if (!trimmed) {
      flushAction()
      prevType = null
      continue
    }

    // Шапка сцены
    if (isSceneHeader(trimmed)) {
      flushAction()
      blocks.push({ type: 'sceneHeader', content: trimmed.toUpperCase() })
      prevType = 'sceneHeader'
      lastSigType = 'sceneHeader'
      continue
    }

    // Продолжение шапки сцены (если Word разбил на строки)
    // T-344: переход («ЗАТЕМНЕНИЕ.») — caps+точка ≤12 — не должен
    // вклеиваться в шапку: пропускаем его в transition-ветку ниже
    if (prevType === 'sceneHeader' && trimmed && !isSceneHeader(trimmed) && !isTransition(trimmed)) {
      // T-326: продолжение — это хвост локации/время («— ДЕНЬ», «кв. 5»,
      // «КПП.»), а не первая строка действия или состава. Предложение
      // с финальной пунктуацией («Иван входит.») в шапку не вклеиваем;
      // CAPS-имена («ОСИНА») — это cast, не продолжение шапки.
      const looksLikeHeaderContinuation =
        /^[\s—–-]*(ДЕНЬ|НОЧЬ|УТРО|ВЕЧЕР|РАССВЕТ|ЗАКАТ|ПОЛДЕНЬ|ПОЛНОЧЬ)\b/i.test(trimmed) ||
        // «ДОМ. КВ.5» — точка внутри, но строка не кончается пунктуацией/кавычкой
        (!END_PUNCT_RE.test(trimmed) && !END_QUOTE_RE.test(trimmed) && /[.»]/.test(trimmed)) ||
        // «КПП.»/«С.Ш.» — caps-аббревиатура БЕЗ пробелов; «ОН УШЁЛ.» —
        // короткое caps-действие с пробелами, в шапку не вклеиваем
        (trimmed === trimmed.toUpperCase() && trimmed.endsWith('.') && trimmed.length <= 12 && !/\s/.test(trimmed))
      if (looksLikeHeaderContinuation && trimmed.length < 60) {
        const lastBlock = blocks[blocks.length - 1]
        if (lastBlock && lastBlock.type === 'sceneHeader') {
          lastBlock.content += ' ' + trimmed.toUpperCase()
          continue
        }
      }
    }

    // Переход — ДО проверки состава: «ЗАТЕМНЕНИЕ» сразу после шапки
    // иначе съедалось веткой cast (T-326)
    if (isTransition(trimmed)) {
      flushAction()
      blocks.push({ type: 'sceneTransition', content: trimmed })
      prevType = 'sceneTransition'
      lastSigType = 'sceneTransition'
      continue
    }

    // Действующие лица: заглавные через запятую ИЛИ одно имя сразу после шапки
    if (
      (
        prevType === 'sceneHeader' ||
        prevType === 'sceneCast' ||
        (prevType === null && /[,/]/.test(trimmed))
      ) &&
      isCastLine(trimmed) &&
      !isNonCharacterLine(trimmed)
    ) {
      flushAction()
      blocks.push({ type: 'sceneCast', content: trimmed.toUpperCase() })
      prevType = 'sceneCast'
      lastSigType = 'sceneCast'
      continue
    }

    // Продолжение cast line (если Word разбил на строки)
    if (prevType === 'sceneCast' && trimmed && !isCastLine(trimmed)) {
      // T-326: только CAPS — строчное слово («уходит») — это действие/диалог,
      // а не второй кусок списка актёров
      const looksLikeCastContinuation =
        /^[А-ЯЁA-Z\-']+$/.test(trimmed) && trimmed.length < 30
      if (looksLikeCastContinuation) {
        const lastBlock = blocks[blocks.length - 1]
        if (lastBlock && lastBlock.type === 'sceneCast') {
          lastBlock.content += ' ' + trimmed.toUpperCase()
          continue
        }
      }
    }

    // Ремарка (в скобках)
    if (isParenthetical(trimmed)) {
      // Ремарка может идти только после персонажа или другой ремарки
      if (prevType === 'sceneCharacter' || prevType === 'sceneParenthetical') {
        flushAction()
        blocks.push({ type: 'sceneParenthetical', content: trimmed })
        prevType = 'sceneParenthetical'
        lastSigType = 'sceneParenthetical'
        continue
      }
      // Если ремарка вне контекста — считаем действием
      currentActionLines.push(line)
      prevType = 'sceneAction'
      continue
    }

    // Персонаж
    if (isCharacterName(trimmed)) {
      flushAction()
      blocks.push({ type: 'sceneCharacter', content: trimmed.toUpperCase() })
      prevType = 'sceneCharacter'
      lastSigType = 'sceneCharacter'
      continue
    }

    // Всё остальное — действие или диалог
    // Диалог: текст после персонажа/ремарки
    if (
      prevType === 'sceneCharacter' ||
      prevType === 'sceneParenthetical'
    ) {
      flushAction()
      blocks.push({ type: 'sceneDialog', content: trimmed })
      prevType = 'sceneDialog'
      continue
    }

    // Если после диалога — новая строка без разделителя, это может быть:
    // - продолжение диалога (если не похоже на персонажа/шапку)
    // - действие (если это описание)
    if (prevType === 'sceneDialog') {
      // Проверяем: похоже ли это на начало новой реплики?
      // Если строка короткая и заканчивается многоточием или тире — вероятно, продолжение
      blocks.push({ type: 'sceneDialog', content: trimmed })
      prevType = 'sceneDialog'
      lastSigType = 'sceneDialog'
      continue
    }

    // Диалог по Word-отступу: строка сдвинута вправо, а последним значимым
    // блоком был персонаж/ремарка/диалог (пустая строка между ними в Word)
    const indent = line.match(/^[ \t]*/)![0].replace(/\t/g, '    ').length
    if (
      indent >= DIALOG_INDENT &&
      (lastSigType === 'sceneCharacter' ||
        lastSigType === 'sceneParenthetical' ||
        lastSigType === 'sceneDialog')
    ) {
      flushAction()
      blocks.push({ type: 'sceneDialog', content: trimmed })
      prevType = 'sceneDialog'
      lastSigType = 'sceneDialog'
      continue
    }

    // По умолчанию — действие
    currentActionLines.push(line)
    prevType = 'sceneAction'
  }

  flushAction()
  return blocks
}

/**
 * Конвертирует массив блоков в HTML, понятный Tiptap.
 * Каждый блок оборачивается в div с data-type атрибутом.
 */
export function blocksToHtml(blocks: ScreenplayBlock[]): string {
  const typeAttrMap: Record<ScreenplayBlockType, string> = {
    sceneHeader: 'scene-header',
    sceneCast: 'scene-cast',
    sceneAction: 'scene-action',
    sceneCharacter: 'scene-character',
    sceneParenthetical: 'scene-parenthetical',
    sceneDialog: 'scene-dialog',
    sceneTransition: 'scene-transition',
  }

  return blocks
    .map((block) => {
      const attr = typeAttrMap[block.type]
      const escaped = block.content
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
      return `<div data-type="${attr}">${escaped}</div>`
    })
    .join('\n')
}
