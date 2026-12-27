import { useEditor, type Editor } from '@tiptap/react'
import { Plugin, PluginKey, TextSelection, type Transaction, type EditorState } from 'prosemirror-state'
import { Extension } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import Placeholder from '@tiptap/extension-placeholder'
import DragHandle from '@tiptap/extension-drag-handle'
import { useEffect, useCallback, useRef, useState } from 'react'
import { DOMSerializer, DOMParser as PMDOMParser, Node as PMNode } from 'prosemirror-model'
import type { ScriptFormat, TimingSystem } from '../store/scriptStore'
import type { ProjectType } from '../types/project'
import { SceneHeader, SceneCast, SceneAction, SceneCharacter, SceneDialog, SceneTransition, SceneParenthetical } from '../components/tiptap'
import { DialogueHighlightExtension, pluginKey as dialogueHighlightPluginKey } from '../components/tiptap/DialogueHighlightExtension'
import { PovFilterExtension, pluginKey as povFilterPluginKey } from '../components/tiptap/PovFilterExtension'
import { PlanPromptExtension, pluginKey as planPromptPluginKey, type PlanPromptInfo } from '../components/tiptap/PlanPromptExtension'
import { useSmartType, type SmartTypeSuggestion } from './useSmartType'
import { useScriptStore } from '../store/scriptStore'
import { useUiStore } from '../store/uiStore'
import { typographyTransform } from '../utils/autoTypography'
import { handleBracketInput, handleBracketBackspace } from '../utils/autoBrackets'
import { allSceneRanges, moveScene } from '../utils/sceneOps'
import { dayChoices as dayChoicesFor, DAY_TOKEN_SRC } from '../utils/storyDay'
// localStorage больше не используется — контент хранится в scriptStore
import { PageCounter } from '../services/pageCounter'
import { type PageBreakInfo } from '../services/pagination'
import { PageBreaksExtension, pageBreaksPluginKey } from '../components/tiptap/PageBreaksExtension'

import { extractScenesFromDocument } from '../utils/sceneExtractor'
import { convertToWordCompatibleHtml } from '../utils/wordExport'
import { useSceneEditorActions } from './useSceneEditorActions'
import { parseScreenplayText, blocksToHtml } from '../utils/parseScreenplayText'
import { sanitizeHtml, sanitizePlainText, sanitizePlainTextKeepIndent, htmlToPlainLines, isScreenplayContent } from '../utils/pasteSanitizer'
import { safeGetDocument, safeGetWindow } from '../utils/env'
import { createSearchPlugin } from './useScriptSearch'
import { useMultiCursor } from './useMultiCursor'
import { SCENE_NUMBER, bumpSceneNumber, literaVariantNumber } from '../utils/sceneNumber'
import { renumberSceneNumbers } from '../utils/sceneNumbering'

// T-279: полный список типов шапки (9) — единый источник для детекта и автонумерации.
// Точка после типа обязательна во всех паттернах («ИНТ» внутри «ИНТРИГА» не шапка).
const SCENE_TYPE_ALT = 'ИНТ-ЭКСТ|ИНТ-НАТ|НАТ/ИНТ|ИНТ/НАТ|ИНТ/ЭКСТ|ИНТ|ЭКСТ|ПАВ|НАТ'
import { centerCursorBlock } from '../utils/typewriterScroll'
import { RU_TO_EN_REPLACEMENTS, EN_TO_RU_REPLACEMENTS } from '../utils/formatRules'

export interface UseScriptEditorLogicOptions {
  format?: ScriptFormat
  projectType: ProjectType
  /** T-227: явный переключатель сценарных дней (undefined → по типу проекта) */
  storyDays?: boolean
  projectId?: string
  currentSeries: number
  fontFamily: string
  fontSize: number
  isDark: boolean
  genreCoefficient: number
  timingSystem: TimingSystem
  onSceneCountChange?: (count: number) => void
  onStatsChange?: (stats: { scenes: number; pages: number; duration: number; precisePages?: number }) => void
  onScenesChange?: (scenes: Array<{ id: string; number: string; type: string; location: string; sublocation?: string; time: string; cast: string[]; pages: number; charCount: number }>, docSceneIds?: string[]) => void
  focusSceneId?: string
  onConvertReady?: (convertFn: (from: ScriptFormat, to: ScriptFormat) => void) => void
  onReorderReady?: (reorderFn: (fromIndex: number, toIndex: number, newNumbers?: Array<{ id: string; number: string }>) => void) => void
  onFormatReady?: (formatFn: () => string) => void
  /** T-101 scrollspy: UUID сцены, в которой сейчас курсор (объемлющая шапка) */
  onActiveSceneChange?: (sceneId: string | null) => void
  smartTypeCharacters?: string[]
  smartTypeLocations?: string[]
  smartTypeTimes?: string[]
  formatLocked?: boolean
  autoExtractCharacters?: boolean
  initialContent?: string
  onContentChange?: (html: string) => void
  dialogueCharacter?: string | null
  povCharacter?: string | null
  /** T-355/P2: sceneId → промпт плана — серая строка под шапкой сцены */
  planPrompts?: Record<string, PlanPromptInfo>
}

// Единая функция для определения следующего номера сцены
// Всегда ищет МАКСИМАЛЬНЫЙ номер (не количество), чтобы избежать дубликатов
// при удалении сцен из середины
function getNextSceneNumber(doc: PMNode): number {
  let maxNumber = 0
  doc.descendants((node) => {
    if (node.type.name === 'sceneHeader') {
      const headerText = node.textContent.trim()
      const match = headerText.match(new RegExp(`^(${SCENE_NUMBER})\\.`))
      if (match) {
        const numPart = match[1]
        const sceneNum = numPart.includes('-')
          ? parseInt(numPart.split('-')[1], 10)
          : parseInt(numPart, 10)
        if (!isNaN(sceneNum) && sceneNum > maxNumber) {
          maxNumber = sceneNum
        }
      }
    }
  })
  return maxNumber + 1
}

export function useScriptEditorLogic(options: UseScriptEditorLogicOptions) {
  const {
    format: _format,
    projectId,
    projectType,
    storyDays,
    currentSeries,
    fontFamily,
    fontSize,
    isDark,
    onScenesChange,
    onStatsChange,
    focusSceneId,
    onConvertReady,
    onReorderReady,
    onFormatReady,
    onActiveSceneChange,
    genreCoefficient,
    timingSystem,
    smartTypeCharacters,
    smartTypeLocations,
    smartTypeTimes,
    formatLocked,
    autoExtractCharacters,
    initialContent,
    onContentChange,
    dialogueCharacter,
    povCharacter,
    planPrompts,
  } = options

  const showPlaceholders = useScriptStore((s) => s.showPlaceholders)
  // T-105: typewriter-режим — курсор держится на середине экрана
  const typewriterMode = useUiStore((s) => s.typewriterMode)
  const typewriterModeRef = useRef(typewriterMode)
  useEffect(() => { typewriterModeRef.current = typewriterMode }, [typewriterMode])

  const textPrimary = isDark ? '#f1f5f9' : '#111827'
  const editorBg = isDark ? '#111126' : '#fefefe'

  // SmartType — подсказки при наборе (базовые времена суток всегда есть)
  const smartType = useSmartType({
    characters: smartTypeCharacters || [],
    locations: smartTypeLocations || [],
    times: smartTypeTimes || [],
    projectId,
    // Сценарные дни (serial/film по умолч.): быстрые варианты после «РЕЖИМ »
    dayChoices: (mode: string) =>
      (storyDaysRef.current ?? (projectTypeRef.current === 'serial' || projectTypeRef.current === 'film'))
        ? dayChoicesFor(mode, lastOrdinaryDayRef.current)
        : [],
  })
  // Ref-обёртка для SmartType чтобы не менять зависимости useEffect/useEditor
  const smartTypeRef = useRef(smartType)
  // eslint-disable-next-line react-hooks/refs
  smartTypeRef.current = smartType

  // Multi-cursor — редактирование нескольких мест одновременно (Ctrl+D)
  const multiCursor = useMultiCursor()
  const isMultiSelectingRef = multiCursor.isActiveRef
  const multiCursorRef = useRef(multiCursor)
  // eslint-disable-next-line react-hooks/refs
  multiCursorRef.current = multiCursor

  // Refs для динамических callback'ов useEditor (предотвращаем stale closures)
  const onUpdateRef = useRef<(({ editor }: { editor: Editor }) => void) | null>(null)
  const handleKeyDownRef = useRef<((view: Editor['view'], event: KeyboardEvent) => boolean) | null>(null)
  const handleCopyRef = useRef<((view: Editor['view'], event: ClipboardEvent) => boolean) | null>(null)
  const handlePasteRef = useRef<((view: Editor['view'], event: ClipboardEvent) => boolean) | null>(null)

  // Refs для параметров, используемых внутри асинхронных таймаутов (защита от stale closures)
  const timingSystemRef = useRef(timingSystem)
  const genreCoefficientRef = useRef(genreCoefficient)
  const onScenesChangeRef = useRef(onScenesChange)
  const onStatsChangeRef = useRef(onStatsChange)
  const onActiveSceneChangeRef = useRef(onActiveSceneChange)
  const currentSeriesRef = useRef(currentSeries)
  // Последний обычный сценарный день в документе — для подсказки SmartType
  const lastOrdinaryDayRef = useRef<{ mode: string; value: number } | null>(null)

  const projectTypeRef = useRef(projectType)
  const storyDaysRef = useRef(storyDays)
  const autoExtractCharactersRef = useRef(autoExtractCharacters)
  const enterPreset = useUiStore((s) => s.enterPreset)
  const enterPresetRef = useRef(enterPreset)

  // Обновляем refs в useEffect во избежание мутаций во время рендера
  useEffect(() => {
    timingSystemRef.current = timingSystem
    genreCoefficientRef.current = genreCoefficient
    onScenesChangeRef.current = onScenesChange
    onStatsChangeRef.current = onStatsChange
    onActiveSceneChangeRef.current = onActiveSceneChange
    currentSeriesRef.current = currentSeries
    projectTypeRef.current = projectType
    storyDaysRef.current = storyDays
    autoExtractCharactersRef.current = autoExtractCharacters
    enterPresetRef.current = enterPreset
  }, [timingSystem, genreCoefficient, onScenesChange, onStatsChange, currentSeries, projectType, storyDays, autoExtractCharacters, enterPreset, onActiveSceneChange])

  // Флаг защиты от двойной авто-замены
  const isReplacingRef = useRef(false)
  // Таймаут сброса isReplacingRef (единый, чтобы не было утечки памяти)
  const isReplacingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Флаг: последнее нажатие клавиши было Enter — для автоопределения типа блока
  const lastKeyWasEnterRef = useRef(false)
  // Защита от цикла setContent — загружаем initialContent только при создании редактора
  const initialContentLoadedRef = useRef(false)
  // Точное количество страниц (через виртуальный A4-рендеринг)
  const [precisePages, setPrecisePages] = useState<number>(0.1)
  // T-137: поле «перейти к сцене №» (Ctrl+G)
  const [gotoOpen, setGotoOpen] = useState(false)
  // Ref для актуального значения — избегаем stale closure в setTimeout/setCallbacks
  const precisePagesRef = useRef<number>(0.1)
  // Дебаунс для подсчёта страниц (не считать на каждый символ)
  const pageCountTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Сохраняем page breaks для повторного применения после ProseMirror рендера
  const pageBreaksRef = useRef<PageBreakInfo[]>([])
  // Таймаут для гарантийного повторного применения page breaks
  const pageBreakApplyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Per-component PageCounter instance (убран singleton)
  const pageCounterRef = useRef<PageCounter | null>(null)
  // Создаём лениво в точке использования — PageCounter создаёт DOM-контейнер,
  // создание в теле рендера опасно в StrictMode
  // Ref для _format чтобы не добавлять его в deps useEffect (избегаем перезагрузки draft при смене формата)
  const _formatRef = useRef(_format)
  // eslint-disable-next-line react-hooks/refs
  _formatRef.current = _format
  // T-325: актуальный шрифт для PageCounter — тот же, что у редактора
  const fontRef = useRef({ fontFamily, fontSize })
  // eslint-disable-next-line react-hooks/refs
  fontRef.current = { fontFamily, fontSize }

  // Получаем текущий тип блока
  const getCurrentBlockType = useCallback((ed: Editor | null) => {
    if (!ed) return 'paragraph'
    const { $from } = ed.state.selection
    const node = $from.node()
    return node?.attrs?.['data-type'] || node?.type?.name || 'paragraph'
  }, [])

  // Вспомогательная: получить текущий текстовый узел
  const getCurrentTextNode = useCallback((editorInstance: Editor) => {
    const { state } = editorInstance
    const { selection } = state
    const { $from } = selection
    let currentNode = $from.node()
    const allowedTypes = ['paragraph', 'sceneHeader', 'sceneAction', 'sceneCharacter', 'sceneDialog', 'sceneParenthetical', 'sceneTransition']
    if (currentNode && !allowedTypes.includes(currentNode.type.name)) {
      for (let i = $from.depth; i > 0; i--) {
        const node = $from.node(i)
        if (node && allowedTypes.includes(node.type.name)) {
          currentNode = node
          break
        }
      }
    }
    return currentNode
  }, [])

  // Автоопределение типа блока — ШАПКИ + ПЕРСОНАЖИ (посимвольно, с автокапсом)
  const autoDetectPerChar = useCallback((editorInstance: Editor) => {
    // Отключаем автоопределение при active multi-selection
    if (isMultiSelectingRef.current) return

    // Замок формата отключает автоопределение типа (но автокапс шапок всегда работает)
    const shouldDetectType = !formatLocked

    const currentNode = getCurrentTextNode(editorInstance)
    if (!currentNode) return

    const { state } = editorInstance
    const { selection } = state
    const { $from } = selection
    const textContent = currentNode.textContent.trim()
    const currentType = currentNode.type.name

    if (!textContent) return

    // --- Определение типа: шапка ---
    if (shouldDetectType) {
      const headerPattern = new RegExp(`^(${SCENE_NUMBER}\\.\\s*)?(?:${SCENE_TYPE_ALT})\\.`, 'i')
      if (headerPattern.test(textContent) && currentType !== 'sceneHeader') {
        editorInstance.chain().setNode('sceneHeader').command(({ tr }) => { tr.setMeta('addToHistory', false); return true }).run()
        return
      }
    }

    // --- Пустой paragraph → действие (для двойного Enter) ---
    if (shouldDetectType && currentType === 'paragraph' && textContent === '') {
      editorInstance.chain().setNode('sceneAction').command(({ tr }) => { tr.setMeta('addToHistory', false); return true }).run()
      return
    }

    // --- Определение типа: персонаж (посимвольно, В ЛЮБОМ блоке) ---
    // Если текст в КАПСЕ и похож на имя → персонаж
    if (shouldDetectType && (currentType === 'paragraph' || currentType === 'sceneAction')) {
      const isCharacterLike =
        textContent.length >= 2 &&
        textContent.length <= 25 &&
        !textContent.includes('.') &&
        !textContent.includes(',') &&
        /^[А-ЯЁA-Z\s\-']+$/.test(textContent) && // только капс + пробел/дефис/апостроф
        /[А-ЯЁA-Z]/.test(textContent) // хотя бы одна буква
      if (isCharacterLike) {
        editorInstance.chain().setNode('sceneCharacter').command(({ tr }) => { tr.setMeta('addToHistory', false); return true }).run()
        return
      }
    }

    // --- Определение типа: действие (посимвольно, после dialog/parenthetical) ---
    // После sceneDialog/sceneParenthetical → Enter → paragraph
    // Если текст НЕ в капсе (не имя) → это действие (sceneAction), не диалог
    if (shouldDetectType && currentType === 'paragraph') {
      const resolvedPos = state.doc.resolve($from.before())
      const prevNode = resolvedPos.nodeBefore
      const prevType = prevNode?.type.name
      if (
        prevType === 'sceneDialog' ||
        prevType === 'sceneParenthetical'
      ) {
        const isAllCaps = /^[А-ЯЁA-Z\s\-']+$/.test(textContent)
        if (!isAllCaps && textContent.length > 0) {
          editorInstance.chain().setNode('sceneAction').command(({ tr }) => { tr.setMeta('addToHistory', false); return true }).run()
          return
        }
      }
    }

    // --- Автокапс для шапки (всегда) ---
    if (currentType === 'sceneHeader' && !isReplacingRef.current) {
      const upperText = textContent.toUpperCase()
      if (upperText !== textContent) {
        const cursorOffset = selection.from - $from.start()
        isReplacingRef.current = true
        const nodeStart = $from.start()
        const nodeEnd = $from.end()
        editorInstance
          .chain()
          .deleteRange({ from: nodeStart, to: nodeEnd })
          .command(({ tr }) => { tr.insertText(upperText); return true })
          .setTextSelection(nodeStart + Math.min(cursorOffset, upperText.length))
          .command(({ tr }) => { tr.setMeta('addToHistory', false); return true })
          .run()
        if (isReplacingTimeoutRef.current) clearTimeout(isReplacingTimeoutRef.current)
        isReplacingTimeoutRef.current = setTimeout(() => { isReplacingRef.current = false }, 100)
        return
      }
    }

    // --- Автонумерация шапки (всегда) ---
    if (currentType === 'sceneHeader' && !isReplacingRef.current) {
      const upperText = textContent.toUpperCase()

      if (projectType === 'film') {
        const noNumberPattern = new RegExp(`^(?:${SCENE_TYPE_ALT})\\.`, 'i')
        const alreadyNumbered = new RegExp(`^\\d+\\.\\s*(?:${SCENE_TYPE_ALT})\\.`, 'i')
        if (noNumberPattern.test(upperText) && !alreadyNumbered.test(upperText)) {
          const nextNumber = getNextSceneNumber(editorInstance.state.doc)
          const newText = `${nextNumber}. ${upperText}`
          isReplacingRef.current = true
          const nodeStart = $from.start()
          const nodeEnd = $from.end()
          editorInstance
            .chain()
            .deleteRange({ from: nodeStart, to: nodeEnd })
            .command(({ tr }) => { tr.insertText(newText); return true })
            .setTextSelection(nodeStart + newText.length)
            .command(({ tr }) => { tr.setMeta('addToHistory', false); return true })
            .run()
          if (isReplacingTimeoutRef.current) clearTimeout(isReplacingTimeoutRef.current)
          isReplacingTimeoutRef.current = setTimeout(() => { isReplacingRef.current = false }, 100)
          return
        }
      }

      if (projectType === 'serial' && currentSeries > 0) {
        const alreadyHasSeries = new RegExp(`^\\d+-\\d+\\.\\s*(?:${SCENE_TYPE_ALT})\\.`, 'i').test(upperText)
        if (!alreadyHasSeries) {
          const numbered = new RegExp(`^(\\d+)\\.\\s*(?:${SCENE_TYPE_ALT})\\.`, 'i').test(upperText)
          const bare = new RegExp(`^(?:${SCENE_TYPE_ALT})\\.`, 'i').test(upperText)
          // «5. ИНТ. …» → «S-5. ИНТ. …»; голое «ИНТ. …» → «S-N. ИНТ. …» (как в фильме + серия)
          const newText = numbered
            ? `${currentSeries}-${upperText}`
            : bare
              ? `${currentSeries}-${getNextSceneNumber(editorInstance.state.doc)}. ${upperText}`
              : null
          if (newText) {
          isReplacingRef.current = true
          const nodeStart = $from.start()
          const nodeEnd = $from.end()
          editorInstance
            .chain()
            .deleteRange({ from: nodeStart, to: nodeEnd })
            .command(({ tr }) => { tr.insertText(newText); return true })
            .setTextSelection(nodeStart + newText.length)
            .command(({ tr }) => { tr.setMeta('addToHistory', false); return true })
            .run()
          if (isReplacingTimeoutRef.current) clearTimeout(isReplacingTimeoutRef.current)
          isReplacingTimeoutRef.current = setTimeout(() => { isReplacingRef.current = false }, 100)
          return
        }
      }
      }
    }

    // --- Автокапс для персонажа (всегда) ---
    if (currentType === 'sceneCharacter' && !isReplacingRef.current) {
      const upperText = textContent.toUpperCase()
      if (upperText !== textContent) {
        const cursorOffset = selection.from - $from.start()
        isReplacingRef.current = true
        const nodeStart = $from.start()
        const nodeEnd = $from.end()
        editorInstance
          .chain()
          .deleteRange({ from: nodeStart, to: nodeEnd })
          .command(({ tr }) => { tr.insertText(upperText); return true })
          .setTextSelection(nodeStart + Math.min(cursorOffset, upperText.length))
          .command(({ tr }) => { tr.setMeta('addToHistory', false); return true })
          .run()
        if (isReplacingTimeoutRef.current) clearTimeout(isReplacingTimeoutRef.current)
        isReplacingTimeoutRef.current = setTimeout(() => { isReplacingRef.current = false }, 100)
      }
    }
  }, [projectType, currentSeries, formatLocked, getCurrentTextNode])

  // Автоопределение типа блока — ОСТАЛЬНЫЕ (только после Enter)
  // Сейчас: только диалог (персонаж определяется посимвольно в autoDetectPerChar)
  const autoDetectBlockTypeAfterEnter = useCallback((editorInstance: Editor) => {
    // Замок формата отключает автоопределение
    if (formatLocked) return

    const { state } = editorInstance
    const { selection } = state
    const { $from } = selection
    const currentNode = getCurrentTextNode(editorInstance)
    if (!currentNode) return

    const currentType = currentNode.type.name
    const currentText = currentNode.textContent.trim()
    if (!currentText) return

    // Получаем предыдущий блок
    const resolvedPos = state.doc.resolve($from.before())
    const prevNode = resolvedPos.nodeBefore
    const prevType = prevNode?.type.name

    let newType: string | null = null

    // Переход: полностью заглавные спец-слова
    if (/^(РАССВЕТ|ЗАТЕМНЕНИЕ|ПЕРЕХОД|СМЕНА|CUT TO|FADE IN|FADE OUT)$/i.test(currentText)) {
      newType = 'sceneTransition'
    }
    // Ремарка: в скобках, сразу после персонажа или другой ремарки
    else if (
      /^\([^)]*\)$/.test(currentText) &&
      currentType !== 'sceneCast' &&
      (prevType === 'sceneCharacter' || prevType === 'sceneParenthetical')
    ) {
      newType = 'sceneParenthetical'
    }
    // Диалог: после персонажа, ремарки или другого диалога
    else if (currentType === 'paragraph' && (
      prevType === 'sceneCharacter' ||
      prevType === 'sceneParenthetical' ||
      prevType === 'sceneDialog'
    )) {
      newType = 'sceneDialog'
    }

    if (newType && newType !== currentType) {
      editorInstance.chain().setNode(newType).command(({ tr }) => { tr.setMeta('addToHistory', false); return true }).run()
    }
  }, [formatLocked, getCurrentTextNode])

  const editor = useEditor({
    enableInputRules: false,
    enablePasteRules: false,
    extensions: [
      Extension.create({
        name: 'scriptSearchPlugin',
        addProseMirrorPlugins() {
          return [createSearchPlugin()]
        },
      }),
      Extension.create({
        name: 'multiCursorPlugin',
        addProseMirrorPlugins() {
          return [multiCursor.plugin]
        },
      }),
      // Присваивает стабильный sceneId каждой шапке без него —
      // при загрузке, вставке и создании новых сцен
      Extension.create({
        name: 'sceneIdAssign',
        addProseMirrorPlugins() {
          return [new Plugin({
            key: new PluginKey('sceneIdAssign'),
            appendTransaction: (transactions: readonly Transaction[], _oldState: EditorState, newState: EditorState) => {
              if (!transactions.some((t) => t.docChanged)) return null
              const tr = newState.tr
              let touched = false
              newState.doc.descendants((node, pos) => {
                if (node.type.name === 'sceneHeader' && !node.attrs.sceneId) {
                  tr.setNodeMarkup(pos, undefined, { ...node.attrs, sceneId: crypto.randomUUID() })
                  touched = true
                }
              })
              if (!touched) return null
              tr.setMeta('addToHistory', false)
              return tr
            },
          })]
        },
      }),
      PageBreaksExtension,
      StarterKit.configure({
        orderedList: false,
        bulletList: false,
        listItem: false,
        codeBlock: false,
        blockquote: false,
        horizontalRule: false,
        hardBreak: {}, // T-23a: Shift+Enter — мягкий перенос внутри блока
      }),
      SceneHeader,
      SceneCast,
      SceneAction,
      SceneCharacter,
      SceneDialog,
      SceneParenthetical,
      SceneTransition,
      DragHandle,
      DialogueHighlightExtension,
      PovFilterExtension,
      PlanPromptExtension,
      Placeholder.configure({
        placeholder: ({ node, editor: ed }) => {
          const type = node.type.name

          // Подсказки по типу блока
          const hints: Record<string, string> = {
            sceneHeader:       'ИНТ. ЛОКАЦИЯ. ВРЕМЯ',
            sceneCast:         'дед, бабка, внук...',
            sceneAction:       'Опишите действие...',
            sceneCharacter:    'ИМЯ ПЕРСОНАЖА',
            sceneDialog:       'Реплика персонажа...',
            sceneParenthetical:'(пауза)',
            sceneTransition:   'МОНТАЖ:',
            paragraph:         'Начните писать сценарий...',
          }

          if (!hints[type]) return ''

          // Показываем только для первого пустого блока каждого типа
          const { doc } = ed.state
          let firstEmptyOfType: number | null = null
          doc.descendants((n, pos) => {
            if (n.type.name === type && n.nodeSize === 2 && firstEmptyOfType === null) {
              firstEmptyOfType = pos
            }
          })

          // Находим позицию текущего узла
          let currentPos: number | null = null
          doc.descendants((n, pos) => {
            if (n === node) currentPos = pos
          })

          return currentPos === firstEmptyOfType ? hints[type] : ''
        },
        showOnlyCurrent: false,
      }),
    ],
    content: '<p></p>',
    editorProps: {
      attributes: {
        class: `tiptap-editor prose prose-sm max-w-none focus:outline-none format-${_format || 'russian'}`,
        style: `font-family: ${fontFamily}; font-size: ${fontSize}pt;`,
        spellcheck: 'true',
        lang: 'ru',
      },
      handleDOMEvents: {
        copy: (view, event) => handleCopyRef.current?.(view, event) ?? false,
        mousedown: () => {
          if (isMultiSelectingRef.current) {
            multiCursorRef.current.exitMultiSelection(editor)
          }
          return false
        },
      },
      handleKeyDown: (view, event) => handleKeyDownRef.current?.(view, event) ?? false,
      handlePaste: (view, event) => handlePasteRef.current?.(view, event) ?? false,
      handleTextInput: (view, from, to, text) => {
        // T-347: ranges живут в plugin state и мапятся через чужие
        // транзакции — синхронизируем зеркало перед проверкой
        multiCursorRef.current.refresh(editor)
        if (isMultiSelectingRef.current && multiCursorRef.current.rangesRef.current.length > 1) {
          multiCursorRef.current.applyTextToRanges(editor!, text)
          return true
        }
        // T-171: автозакрытие скобок/кавычек (включает взаимодействие с авто-типографикой)
        const ui = useUiStore.getState()
        if (ui.autoCloseBrackets && handleBracketInput(view, from, to, text, { autoTypography: ui.autoTypography })) {
          return true
        }
        // T-72: авто-типографика при наборе (одиночный символ)
        if (text.length === 1 && ui.autoTypography) {
          const $from = view.state.doc.resolve(from)
          const before = $from.parent.textBetween(0, $from.parentOffset, '', '')
          const fix = typographyTransform(before, text)
          if (fix) {
            view.dispatch(view.state.tr.insertText(fix.insert, from - fix.back, to))
            return true
          }
        }
        return false
      },
    },
  })

  // Применяем/убираем CSS-класс placeholders-hidden на DOM-элемент редактора
  useEffect(() => {
    if (!editor) return
    const el = editor.view.dom as HTMLElement
    if (showPlaceholders) {
      el.classList.remove('placeholders-hidden')
    } else {
      el.classList.add('placeholders-hidden')
    }
  }, [editor, showPlaceholders])

  // Обновляем выбранного персонажа в плагине подсветки диалогов
  useEffect(() => {
    if (!editor) return
    const tr = editor.state.tr.setMeta(dialogueHighlightPluginKey, { character: dialogueCharacter || null })
    editor.view.dispatch(tr)
  }, [editor, dialogueCharacter])

  // Обновляем выбранного персонажа в плагине POV Filter
  useEffect(() => {
    if (!editor) return
    const tr = editor.state.tr.setMeta(povFilterPluginKey, { character: povCharacter || null })
    editor.view.dispatch(tr)
  }, [editor, povCharacter])

  // T-355/P2: карта «сцена → промпт плана» в плагин строк-подсказок
  useEffect(() => {
    if (!editor || !planPrompts) return
    const tr = editor.state.tr.setMeta(planPromptPluginKey, { prompts: planPrompts })
    editor.view.dispatch(tr)
  }, [editor, planPrompts])

  // Хук для drag-and-drop, scroll к сцене, обновления номеров
  useSceneEditorActions({
    editor,
    focusSceneId,
    onReorderReady,
    precisePagesRef,
    timingSystem,
    genreCoefficient,
    onScenesChange,
    onStatsChange,
  })

  // Применяем разрывы страниц через PM-декорации (T-16/T-94): meta-транзакция
  // обновляет DecorationSet — PM сам держит атрибуты на нодах при ререндерах.
  // Документ не меняется → в сохранённый HTML и undo маркеры не попадают.
  const applyPageBreaks = useCallback(() => {
    if (!editor || editor.isDestroyed) return
    const tr = editor.state.tr.setMeta(pageBreaksPluginKey, {
      breaks: pageBreaksRef.current,
      format: (_formatRef.current as 'russian' | 'hollywood') || 'russian',
    })
    tr.setMeta('addToHistory', false)
    editor.view.dispatch(tr)
  }, [editor])

  // T-286: принятие подсказки SmartType — единая логика для клавиатуры и мыши.
  // (раньше мышиный onSelect был урезанной копией: без дней, диалога, подлокаций)
  const acceptSmartTypeSuggestion = useCallback((suggestion: SmartTypeSuggestion) => {
    const st = smartTypeRef.current
    if (!suggestion || !editor) return
    const { state } = editor
    const { selection } = state
    const { $from } = selection

    const currentNode = $from.node()
    const nodeText = currentNode?.textContent || ''
    const posInNode = selection.from - $from.start()

    const beforeCursor = nodeText.substring(0, posInNode)
    const match = beforeCursor.match(/[^\s]*$/)
    const currentWord = match ? match[0] : ''

    if (currentWord || suggestion.insertText) {
      // Подлокация: удаляем только последний сегмент после точки
      const isDotted = suggestion.type === 'location' && currentWord.includes('.')
      const delLen = currentWord ? (isDotted ? currentWord.split('.').pop()!.length : currentWord.length) : 0
      const wordStartPos = selection.from - delLen
      const wordEndPos = selection.from

      // Сценарные дни: после режима — пробел (SmartType сам предложит день);
      // иначе классика — режим + '.' → авто-переход к составу
      const storyDaysOn =
        storyDaysRef.current ?? (projectTypeRef.current === 'serial' || projectTypeRef.current === 'film')
      const textToInsert = suggestion.insertText
        ?? (isDotted
          ? suggestion.text.split('.').pop()!
          : suggestion.type === 'time'
            ? suggestion.text + (storyDaysOn && currentNode?.type.name === 'sceneHeader' ? ' ' : '.')
            : suggestion.type === 'day' ? suggestion.text + '.' : suggestion.text)

      const wasCharacterBlock = currentNode?.type.name === 'sceneCharacter'

      editor
        .chain()
        .focus()
        .deleteRange({ from: wordStartPos, to: wordEndPos })
        .command(({ tr }) => { tr.insertText(textToInsert); return true })
        .run()

      st.recordUsage(suggestion)
      st.closeSuggestions()

      // Подлокации: если у выбранной локации есть подобъекты — ставим точку
      // и сразу открываем подсказки второго уровня
      if (suggestion.type === 'location' && smartTypeLocations?.length) {
        const subs = smartTypeLocations.filter(
          (l) => l.startsWith(suggestion.text + '.'),
        )
        if (subs.length) {
          editor.chain().insertContent('.').run()
          st.openSuggestions(
            subs.map((l) => ({
              id: `sub-${l}`,
              text: l,
              insertText: l.slice(suggestion.text.length + 1),
              type: 'location' as const,
              frequency: 0,
            })),
          )
        }
      }

      // Приняли имя персонажа → курсор сразу в блок реплики
      if (wasCharacterBlock) {
        editor.chain().splitBlock().setNode('sceneDialog').run()
      }
    }
  }, [editor, smartTypeLocations])

  // Устанавливаем актуальные callback'и в refs (предотвращаем stale closures в useEditor)
  // eslint-disable-next-line react-hooks/refs
  handleCopyRef.current = (view, event) => {
    const { state } = view
    const { selection } = state
    if (selection.empty) return false

    const doc = safeGetDocument()
    if (!doc) return false
    const div = doc.createElement('div')
    const serializer = DOMSerializer.fromSchema(state.schema)
    div.appendChild(serializer.serializeFragment(selection.content().content))

    const html = convertToWordCompatibleHtml(
      div.innerHTML,
      (_format as 'russian' | 'hollywood') || 'russian',
      fontRef.current,
    )

    event.clipboardData?.setData('text/html', html)
    event.clipboardData?.setData('text/plain', div.textContent || '')
    event.preventDefault()
    return true
  }

  // eslint-disable-next-line react-hooks/refs
  handleKeyDownRef.current = (view, event) => {
    // Ctrl+Z / Cmd+Z — Undo (event.code — не зависит от раскладки)
    if ((event.ctrlKey || event.metaKey) && event.code === 'KeyZ' && !event.shiftKey) {
      event.preventDefault()
      editor?.chain().undo().run()
      return true
    }
    // Ctrl+Y / Cmd+Shift+Z — Redo
    if ((event.ctrlKey || event.metaKey) && (event.code === 'KeyY' || (event.code === 'KeyZ' && event.shiftKey))) {
      event.preventDefault()
      editor?.chain().redo().run()
      return true
    }

    // Ctrl+D — Multi-cursor: выделить слово / добавить следующее совпадение
    if ((event.ctrlKey || event.metaKey) && event.code === 'KeyD') {
      event.preventDefault()
      if (editor) {
        multiCursorRef.current.addNextMatch(editor)
      }
      return true
    }

    // Escape — выйти из multi-selection
    if (event.key === 'Escape' && isMultiSelectingRef.current) {
      event.preventDefault()
      multiCursorRef.current.exitMultiSelection(editor)
      return true
    }

    // Стрелки — сбрасывают multi-selection
    if (isMultiSelectingRef.current && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
      multiCursorRef.current.exitMultiSelection(editor)
      return false // позволяем стандартное перемещение курсора
    }

    // T-347: multi-cursor — Backspace/Delete применяются ко ВСЕМ ranges
    // (раньше удалялся только диапазон под курсором); Enter несовместим
    // со структурной логикой блоков — выходим из режима, клавиша работает обычно
    if (isMultiSelectingRef.current) {
      if ((event.key === 'Backspace' || event.key === 'Delete') && editor) {
        multiCursorRef.current.refresh(editor)
        if (multiCursorRef.current.rangesRef.current.length > 0) {
          event.preventDefault()
          multiCursorRef.current.deleteRanges(editor, event.key === 'Backspace' ? 'backward' : 'forward')
          return true
        }
      } else if (event.key === 'Enter') {
        multiCursorRef.current.exitMultiSelection(editor)
        return false
      }
    }

    // T-171: умный Backspace на пустой паре скобок
    if (event.key === 'Backspace' && useUiStore.getState().autoCloseBrackets && handleBracketBackspace(view)) {
      event.preventDefault()
      return true
    }

    // T-137: Ctrl+G — «перейти к сцене №»
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'g') {
      event.preventDefault()
      setGotoOpen(true)
      return true
    }

    // T-137: Alt+↑/↓ — переместить сцену целиком
    if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault()
      moveScene(view, view.state.selection.from, event.key === 'ArrowUp' ? 'up' : 'down',
        { isSerial: projectTypeRef.current === 'serial', episode: currentSeriesRef.current })
      return true
    }

    const st = smartTypeRef.current
    // T-138: клавиша принятия подсказки — из настроек (Enter по умолчанию, опц. Tab).
    // Shift+Enter не выбирает — это мягкий перенос (T-23a).
    // При acceptKey='tab' открытый попап забирает Tab у цикла типов блока.
    const acceptKey = useUiStore.getState().smartTypeAcceptKey
    const isAccept = acceptKey === 'tab'
      ? event.key === 'Tab' && !event.ctrlKey && !event.metaKey && !event.altKey
      : event.key === 'Enter' && !event.shiftKey
    if (st.isOpen && isAccept) {
      event.preventDefault()
      const suggestion = st.suggestions[st.activeIndex]
      if (suggestion) acceptSmartTypeSuggestion(suggestion)
      return true
    }
    
    if (st.isOpen && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault()
      st.navigateSuggestions(event.key === 'ArrowDown' ? 'down' : 'up')
      return true
    }
    
    if (st.isOpen && event.key === 'Escape') {
      event.preventDefault()
      st.closeSuggestions()
      return true
    }
    
    // Alt+1..7 — быстрое переключение типа блока (сохраняет текст)
    const altKeyMap: Record<string, string> = {
      '1': 'sceneHeader',
      '2': 'sceneAction',
      '3': 'sceneCharacter',
      '4': 'sceneDialog',
      '5': 'sceneParenthetical',
      '6': 'sceneTransition',
      '7': 'sceneCast',
    }
    if (event.altKey && altKeyMap[event.key]) {
      event.preventDefault()
      editor?.chain().setNode(altKeyMap[event.key]).run()
      return true
    }

    // Ctrl+1..7 (Cmd+1..7 на Mac) — быстрое переключение типа блока (сохраняет текст)
    if ((event.ctrlKey || event.metaKey) && altKeyMap[event.key]) {
      event.preventDefault()
      editor?.chain().setNode(altKeyMap[event.key]).run()
      return true
    }

    // Ctrl+Shift+S (Cmd+Shift+S на Mac) — новая сцена
    if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.code === 'KeyS') {
      const { state } = view
      const { $from } = state.selection
      if ($from.depth < 1) return false
      const blockPos = $from.before(1)
      const block = state.doc.nodeAt(blockPos)
      // T-341: курсор внутри шапки — команды нет, но клавишу НЕ съедаем
      // (раньше preventDefault вызывался до проверки → мёртвое нажатие)
      if (!block || block.type.name === 'sceneHeader') return false
      const HeaderType = state.schema.nodes['sceneHeader']
      if (!HeaderType) return false

      event.preventDefault()

      // T-341: номер = предыдущая шапка +1 с сохранением формы
      // («1-5»→«1-6», «14-16-ФБ»→«14-17-ФБ»), фолбэк — max+1.
      // Иначе вставка в середину давала 1,4,2,3 до ручной перенумерации.
      const found = { prev: null as string | null, next: null as string | null, all: [] as string[] }
      state.doc.descendants((node, pos) => {
        if (node.type.name !== 'sceneHeader') return
        const m = node.textContent.trim().match(new RegExp(`^(${SCENE_NUMBER})\\.`))
        if (!m) return
        found.all.push(m[1])
        if (pos < blockPos) found.prev = m[1]
        else if (found.next === null) found.next = m[1]
      })
      const isSerial = projectTypeRef.current === 'serial' && currentSeriesRef.current > 0
      const bumped = found.prev ? bumpSceneNumber(found.prev, 1) : null
      let num = bumped ?? String(getNextSceneNumber(state.doc))
      // T-345: «prev+1» совпал с номером следующей сцены → дубль (1,2,2,3).
      // Канон доп.сцен — литерный вариант предыдущей: 2, 2-А, 2-Б, 3.
      // Не деструктивно: остальные шапки не трогаем, одна undo-ступень.
      if (found.prev && found.next && found.next.toUpperCase() === num.toUpperCase()) {
        const lit = literaVariantNumber(found.prev, new Set(found.all.map((n) => n.toUpperCase())))
        if (lit) num = lit
      }
      // у серии номер уже с префиксом («2-16») — не дублируем серию
      const headerText = isSerial
        ? `${num.includes('-') ? num : `${currentSeriesRef.current}-${num}`}. `
        : `${num}. `

      // T-326: шапка вставляется ПОСЛЕ текущего блока целиком — старый
      // splitBlock()+setNode резал блок посередине и хвост реплики/действия
      // попадал внутрь новой шапки («5. <остаток текста>»)
      editor?.chain().command(({ tr }) => {
        const headerNode = HeaderType.create(null, state.schema.text(headerText))
        const insertPos = blockPos + block.nodeSize
        tr.insert(insertPos, headerNode)
        const inside = insertPos + headerNode.nodeSize - 1
        tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(inside, tr.doc.content.size))))
        return true
      }).run()

      // T-341fix: «prev+1» дублирует номер следующей сцены (1,2,2,3) —
      // прогоняем каноническую перенумерацию по всем шапкам, как это
      // делают операции доски (renumberHeaders). Варианты/суффиксы
      // («-ФБ», «.a», «(бывш)») сохраняет renumberSceneNumbers.
      if (editor) {
        const { state: s2 } = editor
        const numRe = new RegExp(`^\\s*(${SCENE_NUMBER})\\.`)
        const heads: Array<{ from: number; to: number; num: string }> = []
        const nums: string[] = []
        s2.doc.descendants((n, pos) => {
          if (n.type.name !== 'sceneHeader') return
          const text = n.textContent
          const m = text.match(numRe)
          if (!m) return
          const start = pos + 1 + text.indexOf(m[1])
          heads.push({ from: start, to: start + m[1].length, num: m[1] })
          nums.push(m[1])
        })
        if (heads.length > 1) {
          const isSer = projectTypeRef.current === 'serial' && currentSeriesRef.current > 0
          const next = renumberSceneNumbers(nums, isSer, currentSeriesRef.current || 1)
          const tr2 = s2.tr
          for (let i = heads.length - 1; i >= 0; i--) {
            if (next[i] !== heads[i].num) tr2.insertText(next[i], heads[i].from, heads[i].to)
          }
          if (tr2.docChanged) editor.view.dispatch(tr2)
        }
      }
      return true
    }

    // Tab — цикл переключения типов блока (сохраняет текст)
    if (event.key === 'Tab' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const { state } = view
      const { selection } = state
      const { $from } = selection
      const currentNode = $from.node()
      const currentType = currentNode?.type.name

      // Авто-добавление персонажа в cast при уходе с sceneCharacter
      if (currentType === 'sceneCharacter' && autoExtractCharactersRef.current) {
        addCharacterToSceneCast(editor!)
      }

      const blockTypes = ['sceneHeader', 'sceneCast', 'sceneAction', 'sceneCharacter', 'sceneDialog', 'sceneParenthetical', 'sceneTransition']
      // T-317: paragraph — обычный текстовый блок (после Enter-цепочек).
      // Без него idx=-1 → Tab не ловился и фокус выкидывало из редактора.
      // Позиция в цикле — перед sceneAction: Tab → ремарка, Shift+Tab → состав.
      const idx = currentType === 'paragraph'
        ? blockTypes.indexOf('sceneAction') - 1
        : blockTypes.indexOf(currentType)
      if (idx !== -1) {
        event.preventDefault()
        const nextIndex = event.shiftKey
          ? (idx - 1 + blockTypes.length) % blockTypes.length
          : (idx + 1) % blockTypes.length
        editor?.chain().setNode(blockTypes[nextIndex]).run()
        return true
      }
    }
    
    if (event.key === 'Enter' && !event.shiftKey) {
      lastKeyWasEnterRef.current = true

      const { state } = view
      const { selection } = state
      const { $from } = selection
      const currentNode = $from.node()
      const currentType = currentNode?.type.name
      
      if (currentType === 'sceneHeader') {
        event.preventDefault()
        // Если следующий блок уже sceneCast — переходим в него, а не плодим дубли
        const parent = $from.node(-1)
        const nextIdx = $from.index(-1) + 1
        // T-283: Fragment.child за границами бросает RangeError (шапка — последний блок)
        const nextNode = parent && nextIdx < parent.childCount ? parent.child(nextIdx) : null
        if (nextNode?.type.name === 'sceneCast') {
          editor?.chain().setTextSelection($from.after() + 1).run()
        } else {
          editor?.chain().splitBlock().setNode('sceneCast').run()
        }
        return true
      }
      
      if (currentType === 'sceneCast') {
        event.preventDefault()
        editor?.chain().splitBlock().setNode('sceneAction').run()
        return true
      }
      
      if (currentType === 'sceneCharacter') {
        event.preventDefault()
        editor?.chain().splitBlock().setNode('sceneDialog').run()
        return true
      }

      if (currentType === 'sceneParenthetical') {
        event.preventDefault()
        editor?.chain().splitBlock().setNode('sceneDialog').run()
        return true
      }

      if (currentType === 'sceneDialog') {
        event.preventDefault()
        const textContent = currentNode?.textContent?.trim() || ''
        if (textContent === '') {
          // Два Enter подряд (пустая строка) → действие
          editor?.chain().setNode('sceneAction').run()
        } else {
          // После диалога → сразу действие (для двойного Enter)
          editor?.chain().splitBlock().setNode('sceneAction').run()
        }
        return true
      }

      // Обработка Enter в sceneAction
      if (currentType === 'sceneAction') {
        const textContent = currentNode?.textContent?.trim() || ''
        if (textContent === '') {
          event.preventDefault()
          if (enterPresetRef.current === 'kit') {
            // KIT: двойной Enter на пустом → новая сцена
            const nextNumber = getNextSceneNumber(view.state.doc)
            const isSerial = projectTypeRef.current === 'serial' && currentSeriesRef.current > 0
            const headerText = isSerial
              ? `${currentSeriesRef.current}-${nextNumber}. `
              : `${nextNumber}. `
            editor?.chain()
              .splitBlock()
              .setNode('sceneHeader')
              .command(({ tr }) => { tr.insertText(headerText); return true })
              .run()
          } else {
            // KinoPlan / Final Draft: двойной Enter → действие, сцена только по Ctrl+Shift+S
            editor?.chain().splitBlock().setNode('paragraph').run()
          }
          return true
        } else {
          // Первый Enter в sceneAction (с текстом) → paragraph, autoDetect решит
          event.preventDefault()
          editor?.chain().splitBlock().setNode('paragraph').run()
          return true
        }
      }

      // Двойной Enter на пустом paragraph → новая сцена (только пресет KIT)
      // Иначе цепочка обрывается после sceneAction→paragraph
      if (currentType === 'paragraph') {
        const textContent = currentNode?.textContent?.trim() || ''
        if (textContent === '' && enterPresetRef.current === 'kit') {
          event.preventDefault()
          const nextNumber = getNextSceneNumber(view.state.doc)
          const isSerial = projectTypeRef.current === 'serial' && currentSeriesRef.current > 0
          const headerText = isSerial
            ? `${currentSeriesRef.current}-${nextNumber}. `
            : `${nextNumber}. `

          editor?.chain()
            .splitBlock()
            .setNode('sceneHeader')
            .command(({ tr }) => { tr.insertText(headerText); return true })
            .run()
          return true
        }
      }
    }

    return false
  }

  // eslint-disable-next-line react-hooks/refs
  handlePasteRef.current = (_view, event) => {
    const rawText = event.clipboardData?.getData('text/plain') || ''
    const plainText = sanitizePlainText(rawText)
    // T-287: для сценарного парсера отступы значимы (DIALOG_INDENT) —
    // sanitizePlainText их схлопывает, поэтому отдельная чистка
    let keepIndent = sanitizePlainTextKeepIndent(rawText)
    const htmlText = event.clipboardData?.getData('text/html') || ''

    // T-325: вставка целого HTML-документа (Word/Google Docs/веб-страница).
    // text/plain оттуда часто без структуры или вовсе пустой — восстанавливаем
    // построчный текст из блочных тегов и скармливаем сценарному парсеру.
    if (htmlText && /<html[\s>]|<body[\s>]|<p[\s>]|<div[\s>]|<li[\s>]/i.test(htmlText)) {
      // T-328: HTML→текст живёт в utils/pasteSanitizer — hooks не трогают DOM напрямую
      const fromHtml = sanitizePlainTextKeepIndent(htmlToPlainLines(htmlText))
      // Берём HTML-версию, только если она не хуже plain text (есть структура)
      if (fromHtml.split('\n').filter((l) => l.trim()).length > keepIndent.split('\n').filter((l) => l.trim()).length) {
        keepIndent = fromHtml
      }
    }

    const maybeUpdateCast = () => {
      if (autoExtractCharactersRef.current && editor) {
        updateSceneCastBlocks(editor)
      }
    }

    // 1. Если plain text похож на сценарий → парсим в блоки (отступы сохранены)
    if (keepIndent && isScreenplayContent(keepIndent)) {
      event.preventDefault()
      const blocks = parseScreenplayText(keepIndent)
      if (blocks.length > 0) {
        const html = blocksToHtml(blocks)
        editor?.chain().insertContent(html).run()
        maybeUpdateCast()
        return true
      }
    }

    // 2. Определяем текущий тип блока
    const currentType = editor ? getCurrentBlockType(editor) : null

    // 3. Для sceneHeader / sceneCharacter / sceneDialog → только plain text без форматирования
    if (currentType === 'sceneHeader' || currentType === 'sceneCharacter' || currentType === 'sceneDialog' || currentType === 'sceneTransition') {
      if (plainText) {
        event.preventDefault()
        editor?.chain().command(({ tr }) => { tr.insertText(plainText); return true }).run()
        maybeUpdateCast()
        return true
      }
      return false
    }

    // 4. Внутренний copy-paste: фрагменты с data-type scene-* — наш формат,
    // вставляем как есть (схема Tiptap отбросит всё неизвестное)
    if (htmlText && /data-type="scene-(header|cast|action|character|dialog|parenthetical|transition)"/.test(htmlText)) {
      event.preventDefault()
      // T-326: вставляемые сцены — НОВЫЕ сущности: data-scene-id оригинала
      // обязан смениться. Дубль UUID → mergeIncomingScenes молча выкидывает
      // копию из стора: в редакторе две сцены, в навигаторе/статистике одна.
      const html = htmlText.replace(
        /data-scene-id="[^"]*"/g,
        () => `data-scene-id="${crypto.randomUUID()}"`,
      )
      editor?.chain().insertContent(html).run()
      maybeUpdateCast()
      return true
    }

    // 5. Для sceneAction / sceneParenthetical → sanitize HTML если есть, иначе plain text
    if (htmlText && htmlText.length > 0 && !htmlText.includes('<html>')) {
      // Вероятно, это HTML из Word — sanitize
      event.preventDefault()
      const cleanHtml = sanitizeHtml(htmlText)
      editor?.chain().insertContent(cleanHtml).run()
      maybeUpdateCast()
      return true
    }

    // 5. Fallback: если есть plain text → вставляем его (уже sanitized)
    if (plainText && plainText.length > 0) {
      event.preventDefault()
      editor?.chain().command(({ tr }) => { tr.insertText(plainText); return true }).run()
      maybeUpdateCast()
      return true
    }

    return false
  }

  // eslint-disable-next-line react-hooks/refs
  onUpdateRef.current = ({ editor: editorInstance }) => {
    const html = editorInstance.getHTML()

    onContentChange?.(html)

    if (pageCountTimeoutRef.current) {
      clearTimeout(pageCountTimeoutRef.current)
    }
    pageCountTimeoutRef.current = setTimeout(() => {
      calculateAndReportStats(editorInstance)
      pageCountTimeoutRef.current = null
    }, 150)

    // Отключаем автоформатирование при active multi-selection
    if (isMultiSelectingRef.current) {
      smartTypeRef.current.closeSuggestions()
      return
    }

    autoDetectPerChar(editorInstance)

    // Определение типа блока для персонажей/диалога/ремарки/перехода — только после Enter
    if (lastKeyWasEnterRef.current) {
      lastKeyWasEnterRef.current = false
      autoDetectBlockTypeAfterEnter(editorInstance)

      // Авто-добавление персонажа в cast сцены после Enter в диалоге
      if (autoExtractCharactersRef.current) {
        addCharacterToSceneCast(editorInstance)
      }
    }
    
    const { state } = editorInstance
    const { selection } = state
    const { $from } = selection
    const currentType = getCurrentBlockType(editorInstance)
    
    const st = smartTypeRef.current
    if (currentType === 'sceneHeader' || currentType === 'paragraph' || currentType === 'sceneCharacter' || currentType === 'sceneCast') {
      const currentNode = $from.node()
      const nodeText = currentNode?.textContent || ''
      const nodeStartPos = $from.start()
      const posInNode = selection.from - nodeStartPos
      const smartTypeBlockType = currentType === 'sceneCharacter' ? 'sceneCharacter' : currentType === 'sceneCast' ? 'sceneCast' : 'sceneHeader'
      st.updateSuggestions(nodeText, posInNode, smartTypeBlockType)
    } else {
      st.closeSuggestions()
    }

    // Авто-переход к составу: шапка завершена временем/днём
    // («ДЕНЬ.», «НОЧЬ.», «ДЕНЬ 32.», «ДЕНЬ Х.», «ДЕНЬ ФЛЕШБЕК.»)
    // Срабатывает и при ручном наборе, и при выборе подсказки SmartType
    if (currentType === 'sceneHeader' && !isReplacingRef.current) {
      const node = $from.node()
      const text = node?.textContent || ''
      const atEnd = $from.parentOffset === (node?.content.size ?? -1)
      if (atEnd && new RegExp(`(ДЕНЬ|НОЧЬ|УТРО|ВЕЧЕР|РАССВЕТ|ЗАКАТ|РАННЕЕ УТРО|ПОЗДНЯЯ НОЧЬ)(?:[\\s.]+(?:${DAY_TOKEN_SRC}))?\\s*\\.\\s*$`, 'i').test(text)) {
        // T-283: следующий блок уже sceneCast — идём в него, второй не плодим
        // (зеркало Enter-обработчика; экстрактор читает только первый cast)
        const parent = $from.node(-1)
        const nextIdx = $from.index(-1) + 1
        const nextNode = parent && nextIdx < parent.childCount ? parent.child(nextIdx) : null
        if (nextNode?.type.name === 'sceneCast') {
          editorInstance.chain().setTextSelection($from.after() + 1).run()
        } else {
          editorInstance.chain().splitBlock().setNode('sceneCast').run()
        }
      }
    }
  }

  // Обновляем CSS-класс формата при переключении RU/EN
  useEffect(() => {
    if (!editor) return
    const el = editor.view.dom as HTMLElement
    el.classList.remove('format-russian', 'format-hollywood', 'format-custom')
    el.classList.add(`format-${_format || 'russian'}`)
  }, [editor, _format])

  // Подписываемся на 'update' динамически (useEditor не обновляет callback'и)
  useEffect(() => {
    if (!editor) return
    const handler = ({ editor: ed }: { editor: Editor }) => onUpdateRef.current?.({ editor: ed })
    editor.on('update', handler)
    return () => { editor.off('update', handler) }
  }, [editor])

  // T-101 scrollspy: активная сцена следует за курсором — берём последнюю
  // шапку до позиции выделения (объемлющая сцена), коллбэк только при смене
  useEffect(() => {
    if (!editor) return
    let lastSceneId: string | null = null
    const handler = () => {
      const { state } = editor
      const topIndex = state.selection.$from.index(0)
      let sceneId: string | null = null
      for (let i = 0; i <= topIndex && i < state.doc.childCount; i++) {
        const node = state.doc.child(i)
        if (node.type.name === 'sceneHeader') {
          sceneId = (node.attrs.sceneId as string | null) ?? null
        }
      }
      if (sceneId !== lastSceneId) {
        lastSceneId = sceneId
        onActiveSceneChangeRef.current?.(sceneId)
      }
    }
    editor.on('selectionUpdate', handler)
    return () => { editor.off('selectionUpdate', handler) }
  }, [editor])

  // T-105 typewriter: блок с курсором держится на вертикальной середине экрана.
  // Без smooth — при наборе каждая буква иначе вызывает плавную прокрутку
  useEffect(() => {
    if (!editor) return
    const center = () => {
      if (typewriterModeRef.current) centerCursorBlock(editor)
    }
    editor.on('selectionUpdate', center)
    editor.on('update', center)
    return () => {
      editor.off('selectionUpdate', center)
      editor.off('update', center)
    }
  }, [editor])

  // Декорации разрывов управляются плагином PageBreaksExtension —
  // PM пересоздаёт их при ререндерах автоматически, наблюдать не нужно.

  // Перехватываем Ctrl+D на уровне window, чтобы браузер не открывал диалог закладок
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // T-285: только глушим диалог закладок и только в фокусе редактора —
      // addNextMatch выполняет PM handleKeyDown (иначе два совпадения за нажатие);
      // вне редактора — стандартное поведение браузера
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyD' && editor?.isFocused) {
        e.preventDefault()
      }
    }
    const win = safeGetWindow()
    if (!win) return
    win.addEventListener('keydown', handler, true)
    return () => win.removeEventListener('keydown', handler, true)
  }, [editor])

  // Cleanup: очищаем все timeout и DOM при unmount
  useEffect(() => {
    return () => {
      if (isReplacingTimeoutRef.current) {
        clearTimeout(isReplacingTimeoutRef.current)
        isReplacingTimeoutRef.current = null
      }
      if (pageCountTimeoutRef.current) {
        clearTimeout(pageCountTimeoutRef.current)
        pageCountTimeoutRef.current = null
      }
      if (pageBreakApplyTimeoutRef.current) {
        clearTimeout(pageBreakApplyTimeoutRef.current)
        pageBreakApplyTimeoutRef.current = null
      }
      pageCounterRef.current?.destroy()
      pageCounterRef.current = null
    }
  }, [])

  // Хелпер: обновить sceneCast блоки в редакторе из диалогов (при загрузке / вставке)
  const updateSceneCastBlocks = useCallback((editorInstance: Editor) => {
    const { doc, tr } = editorInstance.state
    let modified = false

    // Собираем ВСЕ блоки верхнего уровня документа
    const blockNodes: Array<{ node: any; pos: number }> = []
    doc.forEach((node: any, offset: number) => {
      blockNodes.push({ node, pos: offset })
    })

    // Обрабатываем каждую сцену: ищем sceneHeader → sceneCast → sceneCharacter в пределах сцены
    const scenesToUpdate: Array<{
      castPos: number
      castEndPos: number
      currentCastText: string
      dialogChars: string[]
      sceneNumber: string
    }> = []

    for (let i = 0; i < blockNodes.length; i++) {
      const { node } = blockNodes[i]
      if (node.type.name !== 'sceneHeader') continue

      const headerText = node.textContent.trim()
      const numMatch = headerText.match(new RegExp(`^(${SCENE_NUMBER})\\.`))
      const sceneNumber = numMatch ? numMatch[1] : '?'

      let castPos = -1
      let castEndPos = -1
      let currentCastText = ''
      const dialogChars: string[] = []
      const seenChars = new Set<string>()

      // Сканируем блоки ПОСЛЕ текущего sceneHeader ДО следующего
      for (let j = i + 1; j < blockNodes.length; j++) {
        const { node: childNode, pos: childPos } = blockNodes[j]

        // Достигли следующей сцены — стоп
        if (childNode.type.name === 'sceneHeader') break

        // Первый cast блок после шапки
        if (childNode.type.name === 'sceneCast' && castPos === -1) {
          castPos = childPos
          castEndPos = childPos + childNode.nodeSize
          currentCastText = childNode.textContent.trim()
        }

        // Персонажи из диалогов ТОЛЬКО внутри этой сцены
        // Скобочные уточнения снимаем: «ИВАН (З/К)» → «ИВАН»
        if (childNode.type.name === 'sceneCharacter') {
          const cleanName = childNode.textContent.replace(/\s*\([^)]*\)/g, '').trim()
          const charName = cleanName.toUpperCase()
          if (charName && !seenChars.has(charName)) {
            seenChars.add(charName)
            dialogChars.push(cleanName)
          }
        }
      }

      if (castPos !== -1) {
        scenesToUpdate.push({ castPos, castEndPos, currentCastText, dialogChars, sceneNumber })
      }
    }

    // Обрабатываем в обратном порядке (справа налево), чтобы позиции не съезжали
    for (let i = scenesToUpdate.length - 1; i >= 0; i--) {
      const { castPos, castEndPos, currentCastText, dialogChars } = scenesToUpdate[i]

      if (dialogChars.length === 0) {
        continue
      }

      // Разбираем текущий cast
      const currentNames = currentCastText
        ? currentCastText.split(/[,;]+/).map((s: string) => s.trim()).filter(Boolean)
        : []

      const seen = new Set(currentNames.map((n: string) => n.toUpperCase()))
      const newNames: string[] = []

      // Добавляем новых из диалогов
      dialogChars.forEach((name) => {
        const upper = name.toUpperCase()
        if (!seen.has(upper)) {
          seen.add(upper)
          newNames.push(name)
        }
      })

      if (newNames.length === 0) {
        continue
      }

      // Обновляем текст cast блока: текущий + новые
      const mergedCast = currentNames.length > 0
        ? `${currentNames.join(', ')}, ${newNames.join(', ')}`
        : newNames.join(', ')

      tr.insertText(mergedCast, castPos + 1, castEndPos - 1)
      modified = true
    }

    if (modified) {
      tr.setMeta('addToHistory', false)
      editorInstance.view.dispatch(tr)
    }
  }, [])

  // Хелпер: авто-добавление персонажа в cast текущей сцены при Enter после диалога
  const addCharacterToSceneCast = useCallback((editorInstance: Editor) => {
    const { state } = editorInstance
    const { selection } = state

    // Собираем все блоки верхнего уровня
    const blocks: Array<{ node: PMNode; pos: number }> = []
    state.doc.forEach((node: PMNode, pos: number) => {
      blocks.push({ node, pos })
    })

    // Найти текущий блок по позиции курсора
    let currentIndex = -1
    for (let i = 0; i < blocks.length; i++) {
      const { node, pos } = blocks[i]
      const end = pos + node.nodeSize
      if (pos <= selection.from && selection.from <= end) {
        currentIndex = i
        break
      }
    }
    if (currentIndex === -1) return

    const currentBlock = blocks[currentIndex].node
    const currentType = currentBlock.type.name

    // Работаем только после Enter в sceneCharacter или sceneDialog
    let charName = ''
    if (currentType === 'sceneCharacter') {
      charName = currentBlock.textContent.trim()
    } else if (currentType === 'sceneDialog') {
      // Ищем ближайший sceneCharacter выше (внутри той же сцены)
      for (let i = currentIndex - 1; i >= 0; i--) {
        if (blocks[i].node.type.name === 'sceneCharacter') {
          charName = blocks[i].node.textContent.trim()
          break
        }
        if (blocks[i].node.type.name === 'sceneHeader') break
      }
    }

    if (!charName || charName.length < 2) return

    // Идём вверх до ближайшего sceneHeader и берём его cast блок
    let castBlock: { pos: number; end: number; text: string } | null = null
    for (let i = currentIndex - 1; i >= 0; i--) {
      if (blocks[i].node.type.name === 'sceneHeader') {
        const nextBlock = blocks[i + 1]
        if (nextBlock && nextBlock.node.type.name === 'sceneCast') {
          castBlock = {
            pos: nextBlock.pos,
            end: nextBlock.pos + nextBlock.node.nodeSize,
            text: nextBlock.node.textContent.trim(),
          }
        }
        break
      }
    }

    if (!castBlock) return

    // Проверяем, есть ли уже
    const names = castBlock.text
      ? castBlock.text.split(/[,;]+/).map((s: string) => s.trim()).filter(Boolean)
      : []
    const upperName = charName.toUpperCase()
    const exists = names.some((n: string) => n.toUpperCase() === upperName)

    if (exists) return

    // Добавляем
    const newText = castBlock.text
      ? `${castBlock.text}, ${charName}`
      : charName

    const tr = state.tr
    tr.insertText(newText, castBlock.pos + 1, castBlock.end - 1)
    tr.setMeta('addToHistory', false)
    editorInstance.view.dispatch(tr)
  }, [])

  // Хелпер: расчёт статистики и отправка в коллбэки (используется в onUpdate и при загрузке)
  const calculateAndReportStats = useCallback((editorInstance: Editor) => {
    const html = editorInstance.getHTML()
    const result = (pageCounterRef.current ??= new PageCounter()).calculatePagesWithBreaks(
      html,
      (_formatRef.current as 'russian' | 'hollywood') || 'russian',
      { fontFamily: fontRef.current.fontFamily, fontSize: fontRef.current.fontSize }
    )
    setPrecisePages(result.totalPages)
    precisePagesRef.current = result.totalPages

    const { scenes: extractedScenes, stats, docSceneIds } = extractScenesFromDocument({
      doc: editorInstance.state.doc,
      forcedPages: result.totalPages,
      precisePagesFallback: precisePagesRef.current,
      timingSystem: timingSystemRef.current,
      genreCoefficient: genreCoefficientRef.current,
    })
    onScenesChangeRef.current?.(extractedScenes, docSceneIds)
    onStatsChangeRef.current?.(stats)

    // Последний обычный день для рекомендации SmartType (спец/УДАЛЕНА не считаются)
    const lastOrd = [...extractedScenes].reverse().find(
      (s) => !s.omitted && s.storyDay?.kind === 'normal' && s.storyDay.value != null && s.mode
    )
    lastOrdinaryDayRef.current = lastOrd
      ? { mode: lastOrd.mode!, value: lastOrd.storyDay!.value! }
      : null

    // Обучаем SmartType
    const allCast = new Set<string>()
    const allLocations = new Set<string>()
    const allTimes = new Set<string>()
    extractedScenes.forEach((s) => {
      s.cast.forEach((c) => allCast.add(c))
      if (s.location) allLocations.add(s.location)
      if (s.time) allTimes.add(s.time)
    })
    smartTypeRef.current.updateLists({
      characters: [...allCast],
      locations: [...allLocations],
      times: [...allTimes],
    })

    pageBreaksRef.current = result.breaks
    applyPageBreaks()
  }, [])

  // Загружаем контент только при создании редактора / смене скрипта
  useEffect(() => {
    if (!editor || initialContentLoadedRef.current) return
    if (initialContent) {
      // Загрузка БЕЗ записи в PM-историю: setContent клал документ
      // в undo-стек, и первый Ctrl+Z стирал весь сценарий в пустой документ.
      const { state, view } = editor
      const dom = new window.DOMParser().parseFromString(initialContent, 'text/html')
      const newDoc = PMDOMParser.fromSchema(state.schema).parse(dom.body)
      const tr = state.tr.replaceWith(0, state.doc.content.size, newDoc.content)
      tr.setMeta('addToHistory', false)
      view.dispatch(tr)
    }
    initialContentLoadedRef.current = true

    // После setContent нужно принудительно пересчитать статистику,
    // потому что onUpdate НЕ срабатывает при setContent
    setTimeout(() => {
      if (editor && editor.isDestroyed) {
        return
      }
      calculateAndReportStats(editor)

      // При загрузке: если авто-добавление включено — обновить sceneCast блоки
      if (autoExtractCharacters) {
        updateSceneCastBlocks(editor)
      }
    }, 100)
  }, [editor, initialContent, calculateAndReportStats, autoExtractCharacters])

  // 4.1 Конвертация формата RU↔EN — передаём функцию в ScriptPage через onConvertReady
  useEffect(() => {
    if (!editor || !onConvertReady) return

    const convertFormat = (from: ScriptFormat, to: ScriptFormat) => {
      if (from === to) return

      // Словари замен: применяются только внутри sceneHeader.
      // Канонические таблицы — formatRules.ts (границы слов совместимы с кириллицей)
      const replacements: [RegExp, string][] =
        from === 'russian' && to === 'hollywood'
          ? RU_TO_EN_REPLACEMENTS.map(([re, rep]) => [new RegExp(re.source, re.flags), rep])
          : EN_TO_RU_REPLACEMENTS.map(([re, rep]) => [new RegExp(re.source, re.flags), rep])

      const tr = editor.state.tr
      const changes: Array<{ from: number; to: number; text: string }> = []

      // Собираем изменения внутри sceneHeader (descendants даёт pos перед узлом)
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === 'sceneHeader') {
          let text = node.textContent
          let changed = false

          for (const [regex, replacement] of replacements) {
            // replace + сравнение вместо .test() — глобальный regex хранит
            // lastIndex между вызовами и пропускал бы совпадения
            const next = text.replace(regex, replacement)
            if (next !== text) {
              text = next
              changed = true
            }
          }

          if (changed && text !== node.textContent) {
            // Содержимое узла: от pos+1 (после открывающего) до pos+node.nodeSize-1 (перед закрывающим)
            const contentFrom = pos + 1
            const contentTo = pos + node.nodeSize - 1
            changes.push({ from: contentFrom, to: contentTo, text })
          }
        }
      })

      // Применяем в обратном порядке (с конца к началу), чтобы позиции не смещались
      changes.sort((a, b) => b.from - a.from).forEach(({ from, to, text }) => {
        tr.delete(from, to)
        tr.insertText(text, from)
      })

      if (tr.docChanged) {
        editor.view.dispatch(tr)
      }
    }

    onConvertReady(convertFormat)
  }, [editor, onConvertReady])

  // Регистрация функции автоформатирования — возвращает текст редактора
  useEffect(() => {
    if (!editor || !onFormatReady) return
    onFormatReady(() => {
      return editor.getText({ blockSeparator: '\n' })
    })
  }, [editor, onFormatReady])

  // Функция для установки типа блока
  const setBlockType = useCallback((type: string) => {
    if (!editor) return
    editor.chain()
      .focus()
      .setNode(type)
      .run()
  }, [editor])

  const currentType = getCurrentBlockType(editor)

  // T-137: переход к сцене по номеру (вкл. литеры «5-А», регистр не важен)
  const gotoScene = useCallback((number: string): boolean => {
    if (!editor) return false
    const norm = (s: string) => s.replace(/[.\s]/g, '').toUpperCase()
    const target = norm(number)
    if (!target) return false
    const hit = allSceneRanges(editor.state.doc).find((r) => norm(r.number) === target)
    if (!hit) return false
    const pos = hit.start + 1
    editor.chain().focus().setTextSelection(pos).scrollIntoView().run()
    return true
  }, [editor])

  return {
    editor,
    gotoOpen,
    setGotoOpen,
    gotoScene,
    precisePages,
    isDark,
    textPrimary,
    editorBg,
    smartType,
    currentType,
    setBlockType,
    _format,
    multiCursorCount: multiCursor.activeCount,
    acceptSmartTypeSuggestion,
  }
}
