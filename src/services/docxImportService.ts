import { parseScreenplayText, blocksToHtml } from '../utils/parseScreenplayText'

/**
 * T-31: DOCX-импорт сценария.
 * Пайплайн: mammoth → HTML → текст по абзацам → parseScreenplayText → HTML редактора.
 * Абзацы Word становятся строками — parseScreenplayText сам определяет
 * тип каждого блока (шапка/персонаж/реплика/ремарка) по тем же правилам,
 * что и вставка текста в редактор.
 */

const HTML_ENTITIES: Record<string, string> = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
  laquo: '«', raquo: '»', mdash: '—', ndash: '–', hellip: '…',
}

/** Mammoth выдаёт <p>абзац</p> — превращаем в plain text с сохранением пустых строк */
export function mammothHtmlToText(html: string): string {
  return html
    .replace(/<\/p>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(h[1-6]|li|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&([a-z]+);/gi, (m, name) => HTML_ENTITIES[name.toLowerCase()] ?? m)
    .replace(/&#x([0-9a-f]+);/gi, (_m, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_m, code) => String.fromCodePoint(Number(code)))
}

export interface DocxImportResult {
  /** HTML готовый для редактора/script-content */
  html: string
  blockCount: number
  /** Предупреждения от mammoth (неподдержанные элементы и т.п.) */
  warnings: string[]
}

/** T-111: типизированная ошибка импорта — чтобы UI различал причины
 *  и показывал дружелюбные сообщения вместо сырых ошибок mammoth */
export type DocxImportErrorKind = 'not-docx' | 'corrupt'

export class DocxImportError extends Error {
  readonly kind: DocxImportErrorKind
  constructor(kind: DocxImportErrorKind, message: string) {
    super(message)
    this.name = 'DocxImportError'
    this.kind = kind
  }
}

/** .docx — это ZIP: файл обязан начинаться с сигнатуры PK\x03\x04 (или PK\x05\x06 у пустых) */
function hasZipSignature(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 4) return false
  const v = new DataView(buffer)
  return v.getUint8(0) === 0x50 && v.getUint8(1) === 0x4b
}

// T-327: mammoth читает w:ind в AST (paragraph.indent.start, twips),
// но в HTML его не выводит — отступ терялся и DIALOG_INDENT не работал.
// Возвращаем его пробелами: порог 720 twips (0.5") отсекает обычные
// абзацные отступы, 10 пробелов ≥ DIALOG_INDENT (8) в parseScreenplayText.
const MAMMOTH_INDENT_MIN_TWIPS = 720
const MAMMOTH_INDENT_SPACES = 10

interface MammothParagraph {
  type?: string
  indent?: { start?: string | null }
  children?: MammothParagraph[]
}

export function restoreParagraphIndents<T>(doc: T): T {
  const visit = (node: MammothParagraph) => {
    if (!node || typeof node !== 'object') return
    const twips = node.indent?.start ? parseInt(node.indent.start, 10) : 0
    if (node.type === 'paragraph' && twips >= MAMMOTH_INDENT_MIN_TWIPS) {
      node.children = node.children || []
      node.children.unshift({
        type: 'run',
        children: [{ type: 'text', value: ' '.repeat(MAMMOTH_INDENT_SPACES) }],
      } as unknown as MammothParagraph)
    }
    ;(node.children || []).forEach(visit)
  }
  visit(doc as MammothParagraph)
  return doc
}

export async function docxToScreenplayHtml(buffer: ArrayBuffer): Promise<DocxImportResult> {
  if (!hasZipSignature(buffer)) {
    throw new DocxImportError('not-docx', 'Файл не является документом Word (.docx)')
  }
  // ленивый импорт: mammoth (~100КБ) нужен только при импорте файла
  const mammoth = (await import('mammoth')).default
  // browser-сборка mammoth ждёт {arrayBuffer}, node-сборка — {buffer|path}
  const input: { arrayBuffer: ArrayBuffer } & Record<string, unknown> = { arrayBuffer: buffer }
  if (typeof Buffer !== 'undefined') input.buffer = Buffer.from(buffer)
  let result: Awaited<ReturnType<typeof mammoth.convertToHtml>>
  try {
    result = await mammoth.convertToHtml(input, { transformDocument: restoreParagraphIndents })
  } catch (e) {
    throw new DocxImportError('corrupt', `Файл повреждён или не читается: ${(e as Error)?.message || 'ошибка структуры'}`)
  }
  const text = mammothHtmlToText(result.value)
  const blocks = parseScreenplayText(text)
  return {
    html: blocksToHtml(blocks),
    blockCount: blocks.length,
    warnings: result.messages.map((m) => m.message),
  }
}
