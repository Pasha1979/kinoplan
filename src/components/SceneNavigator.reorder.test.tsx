// @vitest-environment jsdom
// T-275: в режиме «Все серии» индексы навигатора ≠ индексам scenes текущего скрипта —
// drag выключен пропом reorderDisabled (plain-список, как при фильтрах)
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest'
import { render, cleanup } from '@testing-library/react'
import SceneNavigator from './SceneNavigator'
import type { Scene } from '../types/scene'

beforeAll(() => {
  Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || (() => {})
})

afterEach(cleanup)

const mk = (id: string, n: string): Scene => ({
  id, number: n, type: 'ИНТ', location: 'ЛОК', time: 'ДЕНЬ', pages: 1, cast: [],
})

const SORTABLE = '[aria-roledescription="sortable"]'

describe('T-275: reorderDisabled — drag выключен', () => {
  it('reorderDisabled=true → карточки без sortable-обёртки', () => {
    render(<SceneNavigator
      scenes={[mk('s1', '1'), mk('s2', '2'), mk('s3', '3')]}
      isDark
      onSceneReorder={vi.fn()}
      reorderDisabled
    />)
    expect(document.querySelectorAll(SORTABLE)).toHaveLength(0)
  })

  it('без пропа и без фильтров → drag присутствует', () => {
    render(<SceneNavigator
      scenes={[mk('s1', '1'), mk('s2', '2'), mk('s3', '3')]}
      isDark
      onSceneReorder={vi.fn()}
    />)
    expect(document.querySelectorAll(SORTABLE).length).toBeGreaterThan(0)
  })
})
