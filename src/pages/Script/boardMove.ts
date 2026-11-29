// T-289: расчёт позиции вставки при переносе сцен внутри одного скрипта (доска).
// toIndex — индекс цели в ИСХОДНОМ массиве (до удаления переносимых).
export function computeMoveInsertIndex<T extends { id: string }>(
  scenes: T[],
  movedIds: ReadonlySet<string>,
  toIndex: number,
): number {
  // T-289: число переносимых сцен ДО цели — корректно и для разрозненного выбора
  const removedBefore = scenes.filter((s, i) => movedIds.has(s.id) && i < toIndex).length
  return Math.max(0, toIndex - removedBefore)
}
