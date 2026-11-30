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
function applyScriptStyles(html: string, format: 'russian' | 'hollywood' = 'russian'): string {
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

  const wrapper = document.createElement('div')
  wrapper.innerHTML = doc.body.innerHTML
  wrapper.setAttribute('style',
    'font-family: "Courier Prime", "Courier New", Courier, monospace; ' +
    'font-size: 12pt; ' +
    'line-height: 1.125;'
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
  private mmToPx = 3.7795 // 1 mm ≈ 3.7795 px при 96 dpi

  constructor() {
    this.createContainer()
  }

  private createContainer() {
    this.container = document.createElement('div')
    // Важно: браузер должен отрендерить контент для корректного scrollHeight.
    // opacity:0 рендерит (в отличие от visibility:hidden или display:none).
    this.container.style.cssText = `
      position: fixed;
      top: 0;
      left: 0;
      width: ${A4_WIDTH_MM}mm;
      padding: 2.5cm 2.5cm 1.25cm 3.75cm;
      box-sizing: border-box;
      font-family: "Courier Prime", "Courier New", Courier, monospace;
      font-size: 12pt;
      line-height: 1.125;
      opacity: 0;
      pointer-events: none;
      word-wrap: break-word;
      z-index: -1;
    `
    document.body.appendChild(this.container)
  }

  /**
   * Возвращает точное количество страниц A4 и массив page breaks.
   */
  calculatePagesWithBreaks(html: string, format: 'russian' | 'hollywood' = 'russian'): PageResult {
    if (!this.container) {
      this.createContainer()
    }

    const styledHtml = applyScriptStyles(html, format)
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
    const totalPages = Math.max(MIN_SCENE_PAGES, parseFloat(rawPages.toFixed(1)))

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

    return { totalPages, breaks, blocks: measured }
  }

  /**
   * Возвращает точное количество страниц A4 для заданного HTML.
   */
  calculatePages(html: string, format: 'russian' | 'hollywood' = 'russian'): number {
    return this.calculatePagesWithBreaks(html, format).totalPages
  }

  /**
   * Возвращает превью HTML для печати (без скрытых стилей).
   */
  getPrintPreview(html: string, format: 'russian' | 'hollywood' = 'russian'): string {
    const styledHtml = applyScriptStyles(html, format)
    const wrapper = document.createElement('div')
    wrapper.innerHTML = styledHtml
    wrapper.setAttribute('style',
      'font-family: "Courier Prime", "Courier New", Courier, monospace; ' +
      'font-size: 12pt; ' +
      'line-height: 1.125; ' +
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
