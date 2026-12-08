import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { pouchStorage } from '../services/storageService'
import { immer } from 'zustand/middleware/immer'
import { useScriptStore } from './scriptStore'
import type { Project } from '../types/project'
import type { Scene } from '../types/scene'
export type { Scene }

interface NormalizedProjectState {
  projects: Record<string, Project>
  scenes: Record<string, Scene>
  currentProjectId: string | null
  isLoading: boolean
  error: string | null
}

interface NormalizedProjectActions {
  setProjects: (projects: Project[]) => void
  deleteProject: (projectId: string) => void
  setCurrentProjectId: (id: string | null) => void
  updateProject: (projectId: string, updates: Partial<Project>) => void
  updateLastOpenedAt: (projectId: string) => void
  toggleFavorite: (projectId: string) => void
  reorderProjects: (orderedIds: string[]) => void
  updateScene: (sceneId: string, updates: Partial<Scene>) => void
  revertScene: (sceneId: string) => void
  commitScene: (sceneId: string) => void
  setScenesBatch: (scenes: Scene[]) => void
  setError: (error: string | null) => void
  setLoading: (loading: boolean) => void
}

type NormalizedProjectStore = NormalizedProjectState & NormalizedProjectActions

// T-21: снимки сцен для отката при ошибке сохранения.
// Хранится вне state — не персистится, не попадает в devtools.
const sceneSnapshots = new Map<string, Scene>()

const initialState: NormalizedProjectState = {
  projects: {},
  scenes: {},
  currentProjectId: null,
  isLoading: false,
  error: null,
}

export const useNormalizedProjectStore = create<NormalizedProjectStore>()(
  persist(
    immer((set, get) => ({
      ...initialState,

      setProjects: (projects) =>
        set((state) => {
          state.projects = projects.reduce<Record<string, Project>>((acc, p) => {
            acc[p.id] = p
            return acc
          }, {})
        }),

      deleteProject: (projectId) =>
        set((state) => {
          delete state.projects[projectId]
          // Удаляем сцены, принадлежащие этому проекту
          Object.keys(state.scenes).forEach((sceneId) => {
            if (state.scenes[sceneId].projectId === projectId) {
              delete state.scenes[sceneId]
            }
          })
        }),

      setCurrentProjectId: (id) =>
        set((state) => {
          state.currentProjectId = id
        }),

      updateProject: (projectId, updates) =>
        set((state) => {
          if (state.projects[projectId]) {
            Object.assign(state.projects[projectId], updates)
          }
        }),

      updateLastOpenedAt: (projectId: string) =>
        set((state) => {
          if (state.projects[projectId]) {
            state.projects[projectId].lastOpenedAt = new Date().toISOString()
          }
        }),

      toggleFavorite: (projectId) =>
        set((state) => {
          if (state.projects[projectId]) {
            state.projects[projectId].isFavorite = !state.projects[projectId].isFavorite
          }
        }),

      reorderProjects: (orderedIds) =>
        set((state) => {
          orderedIds.forEach((id, index) => {
            if (state.projects[id]) {
              state.projects[id].sortOrder = index
            }
          })
        }),

      setScenesBatch: (scenes) =>
        set((state) => {
          // T-315: батч принадлежит конкретному сценарию — заменяем только его
          // сцены. Ключ (projectId, scriptId): правка одной серии сериала не
          // затирает нормализованные сцены остальных серий.
          // Сцены без scriptId (легаси/импорт) — прежняя семантика по projectId.
          //
          // T-343: легаси-сцены без scriptId самовосстанавливаются — владелец
          // выводится по id сцены из scriptStore (нормализованные сцены — копии
          // с тем же id). Иначе после штамповки scriptId в live-пути старые
          // no-scriptId сцены зависали бы в сторе навсегда.
          const ownerBySceneId = new Map<string, string>()
          useScriptStore.getState().scripts.forEach((s) =>
            s.scenes?.forEach((sc) => {
              if (sc.id && !ownerBySceneId.has(sc.id)) ownerBySceneId.set(sc.id, s.id)
            }),
          )
          const effScriptId = (s: { id: string; scriptId?: string }) =>
            s.scriptId ?? ownerBySceneId.get(s.id)
          const stamped = scenes.map((s) => {
            const sid = effScriptId(s)
            return sid && sid !== s.scriptId ? { ...s, scriptId: sid } : s
          })
          const legacyProjects = new Set(
            stamped.filter((s) => !s.scriptId).map((s) => s.projectId),
          )
          const keys = new Set(stamped.map((s) => `${s.projectId}::${s.scriptId ?? ''}`))
          Object.keys(state.scenes).forEach((id) => {
            const sc = state.scenes[id]
            const scSid = effScriptId(sc)
            // легаси-сцена в сторе — дописываем владельца на месте
            if (!sc.scriptId && scSid) sc.scriptId = scSid
            if (scSid
              ? keys.has(`${sc.projectId}::${scSid}`)
              : legacyProjects.has(sc.projectId)) {
              delete state.scenes[id]
            }
          })
          stamped.forEach((s) => { state.scenes[s.id] = s })
        }),

      updateScene: (sceneId, updates) => {
        // Снимок до первого некоммиченного изменения — откат вернёт именно его
        if (!sceneSnapshots.has(sceneId)) {
          const current = get().scenes[sceneId]
          if (current) sceneSnapshots.set(sceneId, current)
        }
        set((state) => {
          if (state.scenes[sceneId]) {
            Object.assign(state.scenes[sceneId], updates)
          }
        })
      },

      revertScene: (sceneId) => {
        const snapshot = sceneSnapshots.get(sceneId)
        if (!snapshot) return
        sceneSnapshots.delete(sceneId)
        set((state) => {
          state.scenes[sceneId] = snapshot
        })
      },

      // Сохранение прошло — снимок больше не нужен
      commitScene: (sceneId) => {
        sceneSnapshots.delete(sceneId)
      },

      setError: (error) => {
        // T-326: no-op без set() — immer всё равно «замораживает» базовый
        // объект даже при отсутствии изменений, что ломало spyOn в тестах
        if (get().error === error) return
        set((state) => {
          state.error = error
        })
      },

      setLoading: (loading) => {
        if (get().isLoading === loading) return
        set((state) => {
          state.isLoading = loading
        })
      },
    })),
    {
      name: 'kinoplan-normalized-projects',
      storage: createJSONStorage(() => pouchStorage),
      // T-326: error/isLoading — сессионное состояние, не данные.
      // Без partialize один неудачный экспорт навсегда ломал HomePage
      // (ошибка переживала перезагрузку, setError(null) нигде не вызывался).
      partialize: (state) => ({
        projects: state.projects,
        scenes: state.scenes,
        currentProjectId: state.currentProjectId,
      }),
    }
  )
)
