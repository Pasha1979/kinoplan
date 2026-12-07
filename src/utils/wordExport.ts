import { SCRIPT_STYLES } from '../constants/scriptStyles'

/**
 * Конвертирует HTML редактора в Word-совместимый HTML с inline-стилями.
 * НЕ заменяет div на p — pageCounter тоже оставляет div, унификация рендеринга.
 */
export function convertToWordCompatibleHtml(
  html: string,
  format: 'russian' | 'hollywood' = 'russian',
  // T-326: шрифт сценария — иначе экспорт в Word игнорировал
  // Script.fontFamily/fontSize, которые редактор и PageCounter учитывают
  font?: { fontFamily?: string; fontSize?: number }
): string {
  const parser = new DOMParser()
  const doc = parser.parseFromString(html, 'text/html')

  const convert = (element: HTMLElement) => {
    const dataType = element.getAttribute('data-type')
    if (dataType && SCRIPT_STYLES[dataType]) {
      const current = element.getAttribute('style') || ''
      const newStyles = SCRIPT_STYLES[dataType][format]
      element.setAttribute('style', current + (current ? '; ' : '') + newStyles)
    }
    Array.from(element.children).forEach((child) => {
      if (child instanceof HTMLElement) convert(child)
    })
  }

  Array.from(doc.body.children).forEach((child) => {
    if (child instanceof HTMLElement) convert(child)
  })

  const wrapper = document.createElement('div')
  wrapper.innerHTML = doc.body.innerHTML
  const family = font?.fontFamily?.trim() || '"Courier New", Courier, monospace'
  const sizePt = font?.fontSize && font.fontSize > 0 ? font.fontSize : 12
  wrapper.setAttribute(
    'style',
    `font-family: ${family}; ` +
      `font-size: ${sizePt}pt; ` +
      'line-height: 1.125; ' +
      'max-width: 21cm; ' +
      'margin: 0 auto;'
  )

  return wrapper.outerHTML
}
