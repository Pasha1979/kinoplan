import { test, expect, type Page } from '@playwright/test'

// Хелперы — те же, что в editor-modes.spec.ts
async function openFreshEditor(page: Page, projectName: string) {
  await page.goto('/')
  const newBtn = page.getByText('Новый проект').or(page.getByText('Создать первый проект'))
  await newBtn.first().click()
  await page.getByPlaceholder(/Например/).fill(projectName)
  await page.getByRole('button', { name: 'Создать проект' }).click()
  await page.waitForURL(/\/project\//)
  await page.waitForTimeout(800)
  await page.getByText('Сценарий', { exact: false }).first().click()
  await page.waitForURL(/\/script/)
  await page.getByText('Написать с нуля').click()
  await page.getByRole('button', { name: 'Создать сценарий' }).click()
  const editor = page.locator('.ProseMirror[contenteditable="true"]').first()
  await expect(editor).toBeVisible({ timeout: 10000 })
  return editor
}

async function pasteText(page: Page, text: string) {
  await page.evaluate((t) => {
    const el = document.querySelector('.ProseMirror[contenteditable="true"]')
    const dt = new DataTransfer()
    dt.setData('text/plain', t)
    el?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
  }, text)
}

// T-136: Outline-режим «каркас сцен» — документ сворачивается до шапок,
// двойной клик разворачивает сцену встроенным редактором, Esc сворачивает/закрывает
test('каркас сцен: сворачивание до шапок, разворачивание по даблклику, выход по Esc', async ({ page }) => {
  const editor = await openFreshEditor(page, `E2E Outline ${Date.now()}`)
  await pasteText(page, '1. ИНТ. ДОМ - ДЕНЬ\n\nИВАН идёт по дому.\n\n2. ЭКСТ. УЛИЦА - НОЧЬ\n\nМАША стоит на улице.')
  await page.waitForTimeout(1200)

  // Открываем каркас по кнопке в шапке
  await page.locator('button[title="Каркас сцен — документ, свёрнутый до шапок"]').click()
  const outline = page.locator('[data-testid="outline-view"]')
  await expect(outline).toBeVisible({ timeout: 5000 })
  await expect(outline.getByText('Каркас сцен')).toBeVisible()
  await expect(outline.getByText('2 сцен')).toBeVisible()

  // Свёрнуто до шапок: строки сцен есть, встроенных редакторов нет.
  // По умолчанию режим «Шапки + синопсис» — видна авто-строка первой реплики
  const rows = outline.locator('[data-testid="outline-row"]')
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText('ИНТ. ДОМ')
  await expect(rows.nth(1)).toContainText('ЭКСТ. УЛИЦА')
  await expect(outline.locator('.tiptap-editor')).toHaveCount(0)
  await expect(outline).toContainText('· авто')

  // Переключаемся в «Шапки» — тексты сцен скрываются полностью
  await outline.getByRole('button', { name: 'Шапки', exact: true }).click()
  await expect(outline).not.toContainText('ИВАН идёт по дому')
  await expect(rows).toHaveCount(2)

  // Двойной клик разворачивает сцену встроенным редактором
  await rows.nth(0).dblclick()
  const sceneEditor = outline.locator('.tiptap-editor')
  await expect(sceneEditor).toHaveCount(1, { timeout: 5000 })
  // вторая сцена остаётся свёрнутой — разворачивание независимое
  await expect(rows.nth(1).locator('.tiptap-editor')).toHaveCount(0)

  // Esc #1 — сворачивает все развёрнутые сцены, каркас остаётся открыт
  await page.keyboard.press('Escape')
  await expect(outline.locator('.tiptap-editor')).toHaveCount(0)
  await expect(outline).toBeVisible()

  // Esc #2 — закрывает каркас, возвращаемся в редактор
  await page.keyboard.press('Escape')
  await expect(outline).toBeHidden({ timeout: 5000 })
  await expect(editor).toBeVisible()
})

// T-136: Alt+↑/↓ в каркасе перемещает сцену — порядок в навигаторе меняется
test('каркас сцен: Alt+↓ перемещает выделенную сцену ниже', async ({ page }) => {
  await openFreshEditor(page, `E2E OutlineMove ${Date.now()}`)
  await pasteText(page, '1. ИНТ. ДОМ - ДЕНЬ\n\nИВАН дома.\n\n2. ЭКСТ. УЛИЦА - НОЧЬ\n\nМАША на улице.\n\n3. ИНТ. ШКОЛА - УТРО\n\nПЕТЯ в классе.')
  await page.waitForTimeout(1200)

  await page.locator('button[title="Каркас сцен — документ, свёрнутый до шапок"]').click()
  const outline = page.locator('[data-testid="outline-view"]')
  await expect(outline).toBeVisible({ timeout: 5000 })
  const rows = outline.locator('[data-testid="outline-row"]')
  await expect(rows).toHaveCount(3)

  // Выделяем первую сцену и опускаем её ниже
  await rows.nth(0).click()
  await page.keyboard.press('Alt+ArrowDown')
  await page.waitForTimeout(600)

  // Порядок поменялся: УЛИЦА теперь первая, ДОМ — вторая
  await expect(rows.nth(0)).toContainText('ЭКСТ. УЛИЦА')
  await expect(rows.nth(1)).toContainText('ИНТ. ДОМ')
  await expect(rows.nth(2)).toContainText('ИНТ. ШКОЛА')
})
