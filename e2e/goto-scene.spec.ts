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

// Текст шапки сцены, в которой стоит курсор (ближайшая шапка выше курсора)
async function currentSceneHeader(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const sel = window.getSelection()
    if (!sel?.anchorNode) return null
    const el = sel.anchorNode.nodeType === 1 ? sel.anchorNode as Element : sel.anchorNode.parentElement
    if (!el) return null
    const headers = [...document.querySelectorAll('.ProseMirror [data-type="scene-header"]')]
    const before = headers.filter((h) =>
      h.contains(el) || (h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING))
    return before.at(-1)?.textContent ?? null
  })
}

// T-137: Ctrl+G «перейти к сцене №» — поле открывается, переход по номеру и литере,
// несуществующий номер не закрывает поле
test('Ctrl+G: переход к сцене по номеру и литере, несуществующий номер не глотает ввод', async ({ page }) => {
  const editor = await openFreshEditor(page, `E2E Goto ${Date.now()}`)
  await pasteText(page,
    '1. ИНТ. ДОМ - ДЕНЬ\n\nИВАН дома.\n\n' +
    '2. ЭКСТ. УЛИЦА - НОЧЬ\n\nМАША на улице.\n\n' +
    '3. ИНТ. ШКОЛА - УТРО\n\nПЕТЯ в классе.\n\n' +
    '2-А. ИНТ. ДВОР - ВЕЧЕР\n\nОЛЯ во дворе.')
  await page.waitForTimeout(1200)

  // Ставим курсор в первую сцену
  await editor.getByText('ИВАН дома.').click()
  expect(await currentSceneHeader(page)).toContain('ДОМ')

  // Ctrl+G открывает поле перехода
  await page.keyboard.press('Control+g')
  const gotoInput = page.locator('[data-testid="goto-scene-input"]')
  await expect(gotoInput).toBeVisible({ timeout: 5000 })

  // Переход по обычному номеру — поле закрывается, курсор в целевой сцене
  await gotoInput.fill('3')
  await page.keyboard.press('Enter')
  await expect(gotoInput).toBeHidden({ timeout: 5000 })
  await page.waitForTimeout(400)
  expect(await currentSceneHeader(page)).toContain('ШКОЛА')

  // Переход по литере «2-А» — регистр/точка не важны
  await page.keyboard.press('Control+g')
  await expect(gotoInput).toBeVisible({ timeout: 5000 })
  await gotoInput.fill('2-а')
  await page.keyboard.press('Enter')
  await expect(gotoInput).toBeHidden({ timeout: 5000 })
  await page.waitForTimeout(400)
  expect(await currentSceneHeader(page)).toContain('ДВОР')

  // Несуществующий номер — поле остаётся открытым (gotoScene вернул false)
  await page.keyboard.press('Control+g')
  await expect(gotoInput).toBeVisible({ timeout: 5000 })
  await gotoInput.fill('999')
  await page.keyboard.press('Enter')
  await expect(gotoInput).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(gotoInput).toBeHidden({ timeout: 5000 })
})

// T-137: Alt+↑/↓ в редакторе перемещает сцену целиком с перенумерацией
test('Alt+↑: сцена перемещается выше целиком', async ({ page }) => {
  const editor = await openFreshEditor(page, `E2E Move ${Date.now()}`)
  await pasteText(page,
    '1. ИНТ. ДОМ - ДЕНЬ\n\nИВАН дома.\n\n' +
    '2. ЭКСТ. УЛИЦА - НОЧЬ\n\nМАША на улице.\n\n' +
    '3. ИНТ. ШКОЛА - УТРО\n\nПЕТЯ в классе.')
  await page.waitForTimeout(1200)

  const headers = () => page.evaluate(() =>
    [...document.querySelectorAll('.ProseMirror [data-type="scene-header"]')].map((h) => h.textContent))
  expect(await headers()).toEqual([
    expect.stringContaining('ДОМ'),
    expect.stringContaining('УЛИЦА'),
    expect.stringContaining('ШКОЛА'),
  ])

  // Курсор во вторую сцену → Alt+↑ поднимает её выше первой.
  // DOM-каретка ставится мгновенно, PM-селекция синхронизируется на следующий тик —
  // без паузы moveScene читает старую позицию (гонка e2e, в приложении не воспроизводится).
  await editor.getByText('МАША на улице.').click()
  expect(await currentSceneHeader(page)).toContain('УЛИЦА')
  await page.waitForTimeout(300)
  await page.keyboard.press('Alt+ArrowUp')
  await page.waitForTimeout(600)

  const after = await headers()
  expect(after[0]).toContain('УЛИЦА')
  expect(after[1]).toContain('ДОМ')
  expect(after[2]).toContain('ШКОЛА')
  // Перенумерация в той же транзакции — порядковые номера снова 1..3
  expect(after[0]).toMatch(/^1\./)
  expect(after[1]).toMatch(/^2\./)
})
