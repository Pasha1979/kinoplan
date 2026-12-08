/**
 * Точный подсчёт страниц сценария через виртуальный рендеринг в A4-контейнере.
 *
 * Создаёт скрытый DOM-элемент с точными размерами A4 (210×297 мм) и полями,
 * рендерит HTML с inline-стилями, измеряет высоту контента и возвращает
 * количество страниц.
 */

import { SCRIPT_STYLES } from '../constants/scriptStyles'
import { A4_WIDTH_MM, A4_HEIGHT_MM, PAGE_MARGIN_TOP_MM, PAGE_MARGIN_BOTTOM_MM, MIN_SCENE_PAGES } from '../constants/scriptConstants'
import { paginateBlocks, type MeasuredBlock, type PageBreakInfo } from './pagination'

/**
 * Применяет inline-стили к HTML для точного рендеринга.
 * НЕ заменяет теги — просто добавляет inline-стили к существующим div.
 * Это важно: иначе <p> внутри <p> (вложенные параграфы из Tiptap)
 * ломают структуру и браузер добавляет лишние margin'ы.
 */
// T-325: шрифт измерительного контейнера — из настроек скрипта
// (Script.fontFamily/fontSize), а не захардкоженный стек. Дефолт —
// канонический screenplay Courier 12pt, как у SCRIPT_STYLES.
const DEFAULT_FONT_FAMILY = '"Courier Prime", "Courier New", Courier, monospace'
const DEFAULT_FONT_SIZE_PT = 12

function fontCss(font?: { fontFamily?: string; fontSize?: number }): { family: string; size: string; lineHeight: string } {
  const family = font?.fontFamily?.trim() || DEFAULT_FONT_FAMILY
  const sizePt = font?.fontSize && font.fontSize > 0 ? font.fontSize : DEFAULT_FONT_SIZE_PT
  return { family, size: `${sizePt}pt`, lineHeight: '1.125' }
}

function applyScriptStyles(html: string, format: 'russian' | 'hollywood' = 'russian', font?: { fontFamily?: string; fontSize?: number }): string {
  const parser = new DOMParser()
  const doc = parser.parseFromString(html, 'text/html')

  const convert = (element: HTMLElement) => {
    const dataType = element.getAttribute('data-type')
    if (dataType && SCRIPT_STYLES[dataType]) {
      // НЕ заменяем тег — просто добавляем inline-стили к существующему div
      const current = element.getAttribute('style') || ''
      const newStyles = SCRIPT_STYLES[dataType][format]
      element.setAttribute('style', current + (current ? '; ' : '') + newStyles)
    }
    // Рекурсивно обрабатываем детей (даже если это data-type элемент —
    // внутри могут быть другие data-type элементы)
    Array.from(element.children).forEach(child => {
      if (child instanceof HTMLElement) convert(child)
    })
  }

  Array.from(doc.body.children).forEach(child => {
    if (child instanceof HTMLElement) convert(child)
  })

  // У первого блока нет «пустой строки перед» — как в Word
  const first = doc.body.firstElementChild
  if (first instanceof HTMLElement) first.style.marginTop = '0'

  const f = fontCss(font)
  const wrapper = document.createElement('div')
  wrapper.innerHTML = doc.body.innerHTML
  wrapper.setAttribute('style',
    `font-family: ${f.family}; ` +
    `font-size: ${f.size}; ` +
    `line-height: ${f.lineHeight};`
  )

  return wrapper.outerHTML
}

export type PageBreak = PageBreakInfo

export interface PageResult {
  totalPages: number
  breaks: PageBreakInfo[]
  /** Замеренные блоки (высоты/отступы) — нужны печати для точки разрыва текста */
  blocks: MeasuredBlock[]
}

export class PageCounter {
  private container: HTMLDivElement | null = null
  private containerFontKey = ''
  private mmToPx = 3.7795 // 1 mm ≈ 3.7795 px при 96 dpi

  constructor() {
    this.createContainer()
  }

  private createContainer(font?: { fontFamily?: string; fontSize?: number }) {
    this.container = document.createElement('div')
    // Важно: браузер должен отрендерить контент для корректного scrollHeight.
    // opacity:0 рендерит (в отличие от visibility:hidden или display:none).
    const f = fontCss(font)
    this.container.style.cssText = `
      position: fixed;
      top: 0;
      left: 0;
      width: ${A4_WIDTH_MM}mm;
      padding: 2.5cm 2.5cm 1.25cm 3.75cm;
      box-sizing: border-box;
      font-family: ${f.family};
      font-size: ${f.size};
      line-height: ${f.lineHeight};
      opacity: 0;
      pointer-events: none;
      word-wrap: break-word;
      z-index: -1;
    `
    document.body.appendChild(this.container)
  }

  private fontKeyOf(font?: { fontFamily?: string; fontSize?: number }): string {
    return `${font?.fontFamily ?? ''}|${font?.fontSize ?? ''}`
  }

  /**
   * Возвращает точное количество страниц A4 и массив page breaks.
   */
  calculatePagesWithBreaks(html: string, format: 'russian' | 'hollywood' = 'russian', font?: { fontFamily?: string; fontSize?: number }): PageResult {
    // T-325: шрифт сменился (другой скрипт/настройки) — пересоздаём контейнер,
    // иначе измерение идёт чужим кеглем
    const fontKey = this.fontKeyOf(font)
    if (this.container && this.containerFontKey !== fontKey) {
      this.destroy()
      this.container = null
    }
    if (!this.container) {
      this.containerFontKey = fontKey
      this.createContainer(font)
    }

    const styledHtml = applyScriptStyles(html, format, font)
    this.container!.innerHTML = styledHtml

    // --- total pages (via scrollHeight, same as before) ---
    // T-302: scrollHeight включает padding контейнера (2.5см+1.25см ≈ 37.5мм) —
    // это не контент, а поля страницы; вычитаем их из высоты
    const cs = window.getComputedStyle(this.container!)
    const contentHeightPx = this.container!.scrollHeight
      - (parseFloat(cs.paddingTop) || 0)
      - (parseFloat(cs.paddingBottom) || 0)
    const contentHeightMm = contentHeightPx / this.mmToPx
    const usablePageHeightMm = A4_HEIGHT_MM - PAGE_MARGIN_TOP_MM - PAGE_MARGIN_BOTTOM_MM
    // Честный подсчёт: страницы в нашей канонической вёрстке (SCRIPT_STYLES),
    // теми же стилями что и экспорт — без подгоночного коэффициента под Word
    const rawPages = contentHeightMm / usablePageHeightMm

    // --- page breaks ---
    // Замеряем блоки DOM, математика пагинации — в чистой paginateBlocks (T-94).
    // styledHtml is wrapped in <div>, so container.children returns only 1 element.
    // We need the wrapper's children to iterate actual content blocks.
    const wrapper = this.container!.children[0] as HTMLElement
    const children = wrapper ? Array.from(wrapper.children) as HTMLElement[] : []

    const measured: MeasuredBlock[] = children.map(child => {
      const style = window.getComputedStyle(child)
      return {
        heightPx: child.offsetHeight,
        marginTopPx: parseFloat(style.marginTop) || 0,
        marginBottomPx: parseFloat(style.marginBottom) || 0,
        dataType: child.getAttribute('data-type'),
      }
    })
    const lineHeightPx = children[0]
      ? parseFloat(window.getComputedStyle(children[0]).lineHeight) || 18
      : 24
    const usablePageHeightPx = usablePageHeightMm * this.mmToPx
    const { breaks } = paginateBlocks(measured, usablePageHeightPx, lineHeightPx)

    // T-344: breaks[0] — всегда старт 1-й страницы, значит breaks.length ===
    // реальному числу страниц в канонической вёрстке. Оценка по высоте
    // (rawPages, округление до 0.1) расходилась с числом breaks — единый
    // источник правды теперь paginateBlocks; rawPages — фолбэк для пустого дока
    const totalPages = Math.max(
      MIN_SCENE_PAGES,
      breaks.length > 0 ? breaks.length : Math.ceil(rawPages),
    )

    return { totalPages, breaks, blocks: measured }
  }

  /**
   * Возвращает точное количество страниц A4 для заданного HTML.
   */
  calculatePages(html: string, format: 'russian' | 'hollywood' = 'russian', font?: { fontFamily?: string; fontSize?: number }): number {
    return this.calculatePagesWithBreaks(html, format, font).totalPages
  }

  /**
   * Возвращает превью HTML для печати (без скрытых стилей).
   */
  getPrintPreview(html: string, format: 'russian' | 'hollywood' = 'russian', font?: { fontFamily?: string; fontSize?: number }): string {
    const styledHtml = applyScriptStyles(html, format, font)
    const wrapper = document.createElement('div')
    wrapper.innerHTML = styledHtml
    const f = fontCss(font)
    wrapper.setAttribute('style',
      `font-family: ${f.family}; ` +
      `font-size: ${f.size}; ` +
      `line-height: ${f.lineHeight}; ` +
      'max-width: 21cm; ' +
      'margin: 0 auto;'
    )
    return wrapper.outerHTML
  }

  destroy() {
    if (this.container && this.container.parentNode) {
      this.container.parentNode.removeChild(this.container)
      this.container = null
    }
  }
}

// УБРАН singleton — каждый компонент создаёт свой instance.
// Это предотвращает race conditions при unmount/remount.
