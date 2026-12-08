/**
 * T-160: создание демо-проекта «Последняя правка» одной кнопкой.
 * Проект + сценарий с полным контентом и метаданными всех вкладок.
 */
import { projectService } from './projectService'
import { useScriptStore } from '../store/scriptStore'
import { useNormalizedProjectStore } from '../store/useProjectStore'
import {
  buildDemoProjectData,
  buildDemoContent,
  buildDemoScenes,
  buildDemoActMarkers,
  buildDemoGroups,
  buildDemoLinks,
  buildDemoTitlePage,
  buildDemoCharacters,
} from '../data/demoProject'
import type { Project } from '../types/project'

/** Создаёт демо-проект и его сценарий. Возвращает созданный проект. */
export async function createDemoProject(): Promise<Project> {
  const project = await projectService.createProject(buildDemoProjectData())

  const script = {
    id: crypto.randomUUID(),
    projectId: project.id,
    title: 'Последняя правка',
    version: 'Черновик v1',
    format: 'russian' as const,
    scenes: buildDemoScenes(),
    characters: buildDemoCharacters(project.id),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    timingSystem: 'page' as const,
    genreCoefficient: 1.0,
    fontFamily: 'Courier New',
    fontSize: 12,
    autoExtractCharacters: true,
    titlePage: buildDemoTitlePage(),
    content: buildDemoContent(),
    actMarkers: buildDemoActMarkers(),
    sceneGroups: buildDemoGroups(),
    sceneLinks: buildDemoLinks(),
  }

  useScriptStore.getState().addScript(script)
  useScriptStore.getState().setCurrentScript(script.id)

  // Сцены — в нормализованный стор (dashboard/карточки читают оттуда)
  const scenes = useScriptStore.getState().scripts
    .find((s) => s.id === script.id)?.scenes ?? []
  if (scenes.length) {
    useNormalizedProjectStore.getState().setScenesBatch(
      scenes.map((s) => ({ ...s, projectId: project.id, scriptId: script.id })),
    )
  }

  return project
}
