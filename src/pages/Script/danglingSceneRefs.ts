import type { Script, ScriptNote } from '../../store/scriptStore'
import type { SceneGroup, SceneLink } from '../../types/scene'

/**
 * T-329: чистка висячих ссылок на удалённые сцены.
 * Чистая функция — покрыта тестами, стор не трогает.
 *
 * ВАЖНО про форму данных:
 * - actMarkers: Record<ключ ('act2'|'mid'|'climax'), sceneId> —
 *   фильтруем по ЗНАЧЕНИЮ, не по ключу!
 * - sceneLinks: {from, to} — обе сцены должны существовать
 * - sceneGroups: sceneIds внутри группы — мёртвые id выкидываем,
 *   опустевшую группу удаляем
 * - notes: ScriptNote глобален по ВСЕМ сценариям проекта (scriptId нет),
 *   поэтому validSceneIds должен содержать id сцен всех скриптов —
 *   иначе снесёт заметки других серий
 */
export interface DanglingRefsInput {
  script: Pick<Script, 'actMarkers' | 'sceneLinks' | 'sceneGroups'>
  /** id сцен, существующих хотя бы в одном скрипте проекта */
  validSceneIds: Set<string>
  notes: ScriptNote[]
  /** T-329fix: автo-чистка заметок выключена — ScriptNote это
   *  пользовательский текст, а UI заметок ещё placeholder: мёртвая
   *  заметка безвредна (не отображается), потерянная — невосстановима.
   *  Структурные ссылки (маркеры/связи/группы) чистим всегда. */
  pruneNotes?: boolean
}

export interface DanglingRefsOutput {
  actMarkers: Record<string, string> | undefined
  sceneLinks: SceneLink[] | undefined
  sceneGroups: SceneGroup[] | undefined
  notes: ScriptNote[]
  changed: boolean
}

const sameIds = (a?: string[], b?: string[]) =>
  (a ?? []).length === (b ?? []).length && (a ?? []).every((id, i) => id === (b ?? [])[i])

export function pruneDanglingSceneRefs(input: DanglingRefsInput): DanglingRefsOutput {
  const { script, validSceneIds: valid, notes } = input
  const { actMarkers, sceneLinks, sceneGroups } = script

  // Маркеры: значение — sceneId. Записи без sceneId или с мёртвым id — мусор.
  const nextMarkers = actMarkers
    ? Object.fromEntries(
        Object.entries(actMarkers).filter(([, sid]) => !!sid && valid.has(sid)),
      )
    : actMarkers
  const markersChanged =
    !!actMarkers &&
    Object.keys(nextMarkers ?? {}).length !== Object.keys(actMarkers).length

  const nextLinks = sceneLinks?.filter((l) => valid.has(l.from) && valid.has(l.to))
  const linksChanged = !!sceneLinks && (nextLinks?.length ?? 0) !== sceneLinks.length

  const nextGroups = sceneGroups
    ?.map((g) => ({ ...g, sceneIds: g.sceneIds.filter((id) => valid.has(id)) }))
    .filter((g) => g.sceneIds.length > 0)
  const groupsChanged =
    !!sceneGroups &&
    (nextGroups?.length !== sceneGroups.length ||
      sceneGroups.some((g, i) => !sameIds(g.sceneIds, nextGroups?.[i]?.sceneIds)))

  const doPruneNotes = input.pruneNotes !== false
  const nextNotes = doPruneNotes ? notes.filter((n) => valid.has(n.sceneId)) : notes
  const notesChanged = doPruneNotes && nextNotes.length !== notes.length

  return {
    actMarkers: nextMarkers,
    sceneLinks: nextLinks,
    sceneGroups: nextGroups,
    notes: nextNotes,
    changed: markersChanged || linksChanged || groupsChanged || notesChanged,
  }
}
