import { useNormalizedProjectStore } from '../store/useProjectStore'
import { safeGetLocalStorage, safeSetLocalStorage, safeRemoveLocalStorage } from './env'

const LEGACY_KEY = 'kinoplan-projects'
const MIGRATED_FLAG = 'kinoplan-legacy-migrated'

interface LegacyStorage {
  state: {
    projects: Record<string, unknown>[]
    currentProjectId: string | null
  }
}

export function migrateLegacyData(): void {
  // Ждём гидрации PouchDB: иначе на пустом синхронном сторе примем
  // «пусто» за «нет проектов» и заложим legacy поверх реальных данных
  const persistApi = useNormalizedProjectStore.persist
  if (persistApi.hasHydrated()) {
    runMigration()
  } else {
    persistApi.onFinishHydration(runMigration)
  }
}

function runMigration(): void {
  if (safeGetLocalStorage(MIGRATED_FLAG) === 'true') return

  const normalizedProjects = useNormalizedProjectStore.getState().projects
  if (Object.keys(normalizedProjects).length > 0) {
    safeSetLocalStorage(MIGRATED_FLAG, 'true')
    return
  }

  try {
    const raw = safeGetLocalStorage(LEGACY_KEY)
    if (!raw) {
      safeSetLocalStorage(MIGRATED_FLAG, 'true')
      return
    }

    const parsed = JSON.parse(raw) as LegacyStorage
    const legacyProjects = parsed?.state?.projects

    if (!Array.isArray(legacyProjects) || legacyProjects.length === 0) {
      safeSetLocalStorage(MIGRATED_FLAG, 'true')
      return
    }

    // T-326: legacy-проекты могут не иметь новых полей (shootingDays,
    // прогресс-метрики) — без дефолтов TodayWidget/computeAlerts падали.
    // Тот же набор дефолтов, что в projectService.importProjectFromJSON.
    const withDefaults = (p: Record<string, unknown>) => ({
      dailyOutput: 0, shootingGroups: 1, plannedShootingDays: 0,
      scriptProgress: 0, castingProgress: 0, locationsProgress: 0, scheduleProgress: 0,
      shotDays: 0, scheduledDays: 0, callSheetsSent: 0, callSheetsConfirmed: 0,
      shootingDays: [], locationsTotal: 0, locationsApproved: 0, locationsInScout: 0,
      shotMinutes: 0, totalMinutes: 0, conflicts: 0, cloudStorage: 'none',
      ...p,
      status: (p.status as string | undefined) ?? 'preproduction',
    })
    useNormalizedProjectStore.getState().setProjects(legacyProjects.map(withDefaults) as never)
    safeSetLocalStorage(MIGRATED_FLAG, 'true')
    safeRemoveLocalStorage(LEGACY_KEY)
  } catch {
    // Миграция не критична — если не удалась, пользователь просто начнёт с чистого листа
    safeSetLocalStorage(MIGRATED_FLAG, 'true')
  }
}
