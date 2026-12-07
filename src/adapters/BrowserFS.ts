import type { FileSystemAdapter } from './FileSystemAdapter'

/** T-326: пользователь закрыл диалог выбора файла — не ошибка, вызывающий код молча выходит */
export class FileSelectionCancelled extends Error {
  constructor() {
    super('Выбор файла отменён')
    this.name = 'FileSelectionCancelled'
  }
}

class BrowserFS implements FileSystemAdapter {
  async readData(key: string): Promise<string | null> {
    try {
      return localStorage.getItem(key)
    } catch {
      return null
    }
  }

  async writeData(key: string, data: string): Promise<void> {
    try {
      localStorage.setItem(key, data)
    } catch (error) {
      console.error('Failed to write to localStorage:', error)
      throw new Error('Не удалось сохранить данные в localStorage', { cause: error })
    }
  }

  async downloadFile(filename: string, content: string, mimeType: string): Promise<void> {
    const blob = new Blob([content], { type: mimeType })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    try {
      a.click()
    } finally {
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
    }
  }

  // T-326: input живёт до settle — иначе событие cancel некуда девать,
  // промис висел вечно и кнопки импорта блокировались до перезагрузки
  private pickFile(acceptMime: string): Promise<File> {
    return new Promise((resolve, reject) => {
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = acceptMime
      input.style.display = 'none'

      let settled = false
      const cleanup = () => {
        input.removeEventListener('cancel', onCancel)
        window.removeEventListener('focus', onFocus)
        input.remove()
      }
      const finish = (fn: () => void) => {
        if (settled) return
        settled = true
        cleanup()
        fn()
      }
      const onCancel = () => finish(() => reject(new FileSelectionCancelled()))
      // Fallback для браузеров без события cancel: фокус вернулся окну,
      // а файл не выбран — считаем диалог отменённым
      const onFocus = () => {
        window.setTimeout(() => {
          if (!settled && !input.files?.length) onCancel()
        }, 300)
      }

      input.addEventListener('cancel', onCancel)
      window.addEventListener('focus', onFocus)

      input.onchange = () => {
        const file = input.files?.[0]
        if (!file) {
          finish(() => reject(new Error('Файл не выбран')))
          return
        }
        finish(() => resolve(file))
      }

      document.body.appendChild(input)
      input.click()
    })
  }

  async uploadFile(acceptMime: string): Promise<string> {
    const file = await this.pickFile(acceptMime)
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as string)
      reader.onerror = () => reject(new Error('Не удалось прочитать файл'))
      reader.readAsText(file)
    })
  }

  async uploadFileBinary(acceptMime: string): Promise<{ name: string; buffer: ArrayBuffer }> {
    const file = await this.pickFile(acceptMime)
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve({ name: file.name, buffer: reader.result as ArrayBuffer })
      reader.onerror = () => reject(new Error('Не удалось прочитать файл'))
      reader.readAsArrayBuffer(file)
    })
  }
}

export const browserFS = new BrowserFS()
