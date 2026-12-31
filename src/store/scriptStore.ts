import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { pouchStorage, saveScriptContent, loadScriptContent, removeScriptContent } from '../services/storageService'
import { refreshSceneCastFromHtml } from '../utils/sceneCastSync'
import type {
  ScriptFormat,
  TimingSystem,
  SceneType,
  TimeOfDay,
  BookmarkColor,
  ScenePriority,
  SceneStatus,
  BreakdownCategory,
  BreakdownElement,
  Scene,
} from '../types/scene'

export type {
  ScriptFormat,
  TimingSystem,
  SceneType,
  TimeOfDay,
  BookmarkColor,
  ScenePriority,
  SceneStatus,
  BreakdownCategory,
  BreakdownElement,
  Scene,
}

export interface Character {
  id: string
  projectId: string
  name: string // «ИВАН» — всегда капслок
  description?: string
  sceneCount: number // сколько сцен участвует (вычисляется)
}

export interface TitlePage {
  title: string
  writtenBy: string
  basedOn: string
  director: string
  company: string
  email: string
  phone: string
  address: string
  draftNumber: string
  date: string
  /** Печатать титульный лист при печати/экспорте */
  print?: boolean
}

export interface Script {
  id: string
  projectId: string
  title: string
  version: string // «Съёмочный», «Режиссёрский», «Черновик v3»
  format: ScriptFormat
  scenes: Scene[]
  characters: Character[]
  createdAt: string
  updatedAt: string
  
  // Настройки хронометража (Фаза 1, шаг 1.2)
  timingSystem: TimingSystem
  genreCoefficient: number
  
  // Настройки шрифта (Фаза 1, шаг 1.2)
  fontFamily: string // 'Courier New', 'Courier Prime', etc.
  fontSize: number // 12
  
  // Автоматическое извлечение персонажей из диалогов в cast сцены
  autoExtractCharacters: boolean
  
  // Title Page (Фаза 1, шаг 1.7)
  titlePage?: TitlePage

  // Полный HTML-контент сценария (из Tiptap редактора)
  content?: string

  // Для сериалов: номер серии (1, 2, 3...). Для фильмов — undefined.
  episodeNumber?: number

  // Структурные маркеры (Статистика): ключ → id сцены, перед которой стоит граница.
  // act2 — вход во 2-й акт, mid — поворот/мидпоинт, climax — кульминация.
  // Нет значения → показываем ориентир по проценту объёма (25/50/80%).
  actMarkers?: Record<string, string>
  /** Папки/группы карточек на доске (фаза 5 «Карточки») */
  sceneGroups?: import('../types/scene').SceneGroup[]
  /** Связи между сценами на доске карточек (фаза 6 «Карточки») */
  sceneLinks?: import('../types/scene').SceneLink[]
  /** ID проблем валидации, которые автор сознательно пропустил */
  dismissedIssues?: string[]
}

export interface ScriptDraft {
  id: string
  scriptId: string
  version: string
  changeLog: string[]
  createdAt: string
  isActive: boolean
  
  // Заделы для продакшена (Фаза 2, шаг 2.4)
  impact?: {
    budgetChange?: number
    scheduleChange?: string
  }
}

export interface ScriptNote {
  id: string
  sceneId: string
  lineNumber: number
  text: string
  author: string
  createdAt: string
}

// ScriptStore

interface ScriptStore {
  scripts: Script[]
  currentScriptId: string | null
  drafts: ScriptDraft[]
  notes: ScriptNote[]
  
  // CRUD для Script
  addScript: (script: Script) => void
  updateScript: (id: string, updates: Partial<Script>) => void
  deleteScript: (id: string) => void
  setCurrentScript: (id: string) => void
  getCurrentScript: () => Script | null
  
  // CRUD для Scene
  addScene: (scriptId: string, scene: Scene) => void
  updateScene: (scriptId: string, sceneId: string, updates: Partial<Scene>) => void
  deleteScene: (scriptId: string, sceneId: string) => void
  reorderScenes: (scriptId: string, sceneIds: string[]) => void
  
  // CRUD для Character
  addCharacter: (scriptId: string, character: Character) => void
  updateCharacter: (scriptId: string, characterId: string, updates: Partial<Character>) => void
  deleteCharacter: (scriptId: string, characterId: string) => void
  
  // CRUD для ScriptDraft
  addDraft: (draft: ScriptDraft) => void
  updateDraft: (draftId: string, updates: Partial<ScriptDraft>) => void
  deleteDraft: (draftId: string) => void
  setActiveDraft: (draftId: string) => void
  
  // CRUD для ScriptNote
  addNote: (note: ScriptNote) => void
  updateNote: (noteId: string, updates: Partial<ScriptNote>) => void
  deleteNote: (noteId: string) => void

  // Замок формата (отключает автоопределение типов и авто-апс)
  formatLocked: boolean
  toggleFormatLock: () => void
  setFormatLocked: (locked: boolean) => void

  /** T-35: ленивая подгрузка контента из отдельного документа script-content:{id} */
  ensureContentLoaded: (scriptId: string) => Promise<void>

  /** T-97: ошибки загрузки контента по scriptId — гейт «Повторить» в UI */
  contentErrors: Record<string, string>

  // Подсказки-placeholder в пустых блоках
  showPlaceholders: boolean
  toggleShowPlaceholders: () => void

}

export const useScriptStore = create<ScriptStore>()(
  persist(
    (set, get) => ({
      scripts: [],
      currentScriptId: null,
      drafts: [],
      notes: [],
      formatLocked: false,
      contentErrors: {},
      showPlaceholders: true,
      
      // Script CRUD
      addScript: (script) => {
        if (script.content !== undefined) saveScriptContent(script.id, script.content)
        set((state) => {
          // T-291: контент записан этим путём → старая ошибка чтения неактуальна
          const { [script.id]: _cleared, ...restErrors } = state.contentErrors
          return {
            scripts: [...state.scripts, script],
            contentErrors: script.content !== undefined ? restErrors : state.contentErrors,
          }
        })
      },

      updateScript: (id, updates) => {
        if (updates.content !== undefined) saveScriptContent(id, updates.content)
        set((state) => {
          // T-291: контент записан этим путём → старая ошибка чтения неактуальна
          const { [id]: _cleared, ...restErrors } = state.contentErrors
          return {
            scripts: state.scripts.map((s) =>
              s.id === id ? { ...s, ...updates, updatedAt: new Date().toISOString() } : s
            ),
            contentErrors: updates.content !== undefined ? restErrors : state.contentErrors,
          }
        })
      },
      
      deleteScript: (id) => {
        removeScriptContent(id)
        set((state) => {
          const doomed = state.scripts.find((s) => s.id === id)
          // T-326: заметки и черновики сценария не должны оставаться висячими
          const sceneIds = new Set((doomed?.scenes ?? []).map((sc) => sc.id))
          return {
            scripts: state.scripts.filter((s) => s.id !== id),
            currentScriptId: state.currentScriptId === id ? null : state.currentScriptId,
            notes: state.notes.filter((n) => !sceneIds.has(n.sceneId)),
            drafts: state.drafts.filter((d) => d.scriptId !== id),
          }
        })
      },
      
      setCurrentScript: (id) =>
        set({ currentScriptId: id }),
      
      getCurrentScript: () => {
        const { scripts, currentScriptId } = get()
        return scripts.find((s) => s.id === currentScriptId) ?? null
      },
      
      // Scene CRUD
      addScene: (scriptId, scene) =>
        set((state) => ({
          scripts: state.scripts.map((s) =>
            s.id === scriptId
              ? { ...s, scenes: [...s.scenes, scene], updatedAt: new Date().toISOString() }
              : s
          ),
        })),
      
      updateScene: (scriptId, sceneId, updates) =>
        set((state) => ({
          scripts: state.scripts.map((s) =>
            s.id === scriptId
              ? {
                  ...s,
                  scenes: s.scenes.map((scene) =>
                    scene.id === sceneId ? { ...scene, ...updates } : scene
                  ),
                  updatedAt: new Date().toISOString(),
                }
              : s
          ),
        })),
      
      deleteScene: (scriptId, sceneId) =>
        set((state) => ({
          scripts: state.scripts.map((s) =>
            s.id === scriptId
              ? {
                  ...s,
                  scenes: s.scenes.filter((scene) => scene.id !== sceneId),
                  updatedAt: new Date().toISOString(),
                }
              : s
          ),
        })),
      
      reorderScenes: (scriptId, sceneIds) =>
        set((state) => ({
          scripts: state.scripts.map((s) => {
            if (s.id !== scriptId) return s
            
            const sceneMap = new Map(s.scenes.map((scene) => [scene.id, scene]))
            const reorderedScenes = sceneIds
              .map((id) => sceneMap.get(id))
              .filter((scene): scene is Scene => scene !== undefined)
              .map((scene, index) => ({ ...scene, order: index }))
            
            return { ...s, scenes: reorderedScenes, updatedAt: new Date().toISOString() }
          }),
        })),
      
      // Character CRUD
      addCharacter: (scriptId, character) =>
        set((state) => ({
          scripts: state.scripts.map((s) =>
            s.id === scriptId
              ? { ...s, characters: [...s.characters, character], updatedAt: new Date().toISOString() }
              : s
          ),
        })),
      
      updateCharacter: (scriptId, characterId, updates) =>
        set((state) => ({
          scripts: state.scripts.map((s) =>
            s.id === scriptId
              ? {
                  ...s,
                  characters: s.characters.map((c) =>
                    c.id === characterId ? { ...c, ...updates } : c
                  ),
                  updatedAt: new Date().toISOString(),
                }
              : s
          ),
        })),
      
      deleteCharacter: (scriptId, characterId) =>
        set((state) => ({
          scripts: state.scripts.map((s) =>
            s.id === scriptId
              ? {
                  ...s,
                  characters: s.characters.filter((c) => c.id !== characterId),
                  updatedAt: new Date().toISOString(),
                }
              : s
          ),
        })),
      
      // ScriptDraft CRUD
      addDraft: (draft) =>
        set((state) => ({ drafts: [...state.drafts, draft] })),
      
      updateDraft: (draftId, updates) =>
        set((state) => ({
          drafts: state.drafts.map((d) => (d.id === draftId ? { ...d, ...updates } : d)),
        })),
      
      deleteDraft: (draftId) =>
        set((state) => ({ drafts: state.drafts.filter((d) => d.id !== draftId) })),
      
      setActiveDraft: (draftId) =>
        set((state) => ({
          drafts: state.drafts.map((d) => ({ ...d, isActive: d.id === draftId })),
        })),
      
      // ScriptNote CRUD
      addNote: (note) =>
        set((state) => ({ notes: [...state.notes, note] })),
      
      updateNote: (noteId, updates) =>
        set((state) => ({
          notes: state.notes.map((n) => (n.id === noteId ? { ...n, ...updates } : n)),
        })),
      
      deleteNote: (noteId) =>
        set((state) => ({ notes: state.notes.filter((n) => n.id !== noteId) })),

      toggleFormatLock: () =>
        set((state) => ({ formatLocked: !state.formatLocked })),

      setFormatLocked: (locked) =>
        set({ formatLocked: locked }),

      toggleShowPlaceholders: () =>
        set((state) => ({ showPlaceholders: !state.showPlaceholders })),

      ensureContentLoaded: async (scriptId) => {
        const existing = get().scripts.find((x) => x.id === scriptId)
        if (!existing || existing.content !== undefined) return
        let html: string | null
        try {
          html = await loadScriptContent(scriptId)
        } catch (e) {
          // T-97: сбой чтения — НЕ подставляем пустой контент (иначе
          // пустой редактор перезапишет реальный текст), а помечаем ошибку
          const message = e instanceof Error ? e.message : 'Ошибка чтения хранилища'
          set((state) => ({ contentErrors: { ...state.contentErrors, [scriptId]: message } }))
          return
        }
        if (get().scripts.find((x) => x.id === scriptId)?.content !== undefined) return
        set((state) => {
          const { [scriptId]: _cleared, ...restErrors } = state.contentErrors
          return {
            contentErrors: restErrors,
            scripts: state.scripts.map((x) => {
              if (x.id !== scriptId) return x
              // B-4: составы сцен из контента — иначе для серий, не открывавшихся
              // в редакторе, cast/dialogCharacters остаются пустыми
              const healed = refreshSceneCastFromHtml(html ?? '', x.scenes ?? [])
              return { ...x, content: html ?? '', ...(healed ? { scenes: healed } : {}) }
            }),
          }
        })
      },
    }),
    {
      name: 'kinoplan-scripts',
      storage: createJSONStorage(() => pouchStorage),
      // T-35: контент не сериализуем в общий документ — он в script-content:{id}
      partialize: (state) => ({
        ...state,
        // T-97: ошибки загрузки — транзиентное состояние, не персистим
        contentErrors: {},
        scripts: state.scripts.map((script) => {
          const { content: _content, ...rest } = script
          return rest
        }),
      }),
      // Миграция старого формата: контент был внутри — выносим в отдельные документы
      onRehydrateStorage: () => (state) => {
        state?.scripts.forEach((script) => {
          if (typeof script.content === 'string' && script.content.length > 0) {
            saveScriptContent(script.id, script.content)
          }
        })
      },
    }
  )
)
