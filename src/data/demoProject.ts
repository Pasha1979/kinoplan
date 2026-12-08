/**
 * T-160: демо-проект «Последняя правка» — короткометражка про сценариста,
 * который открывает «Киноплан». Один клик на HomePage → полноценный проект
 * со всеми вкладками Сценария на реальных данных.
 *
 * Чистые данные + строители: projectService/useScriptStore сюда не импортируем,
 * оркестрация — в services/demoProjectService.ts.
 */
import { parseScreenplayText, blocksToHtml } from '../utils/parseScreenplayText'
import type { Scene, Character, TitlePage } from '../store/scriptStore'
import type { SceneGroup, SceneLink, BreakdownElement, DraftStatus } from '../types/scene'
import type { ProjectDevelopment, DevCharacter, DevLocation } from '../types/development'
import type { Project } from '../types/project'

// ─── Сцены ────────────────────────────────────────────────────────────────

interface DemoSceneSpec {
  id: string
  number: string
  /** Шапка без номера? Нет — полная: «1. ИНТ. КВАРТИРА МАРКА — НОЧЬ» */
  header: string
  /** Тело сцены в формате parseScreenplayText (персонажи КАПСОМ) */
  body: string
  synopsis: string
  draftStatus: string
  colorTag?: Scene['colorTag']
  isBookmarked?: boolean
  bookmarkLabel?: string
  status?: Scene['status']
  shootDayNumber?: number
  priority?: Scene['priority']
  productionNotes?: string
  breakdownElements?: BreakdownElement[]
}

const LAPTOP: BreakdownElement = { id: 'be-laptop', category: 'props', name: 'Ноутбук' }
const COFFEE: BreakdownElement = { id: 'be-coffee', category: 'props', name: 'Термос с кофе' }
const PHONE: BreakdownElement = { id: 'be-phone', category: 'props', name: 'Смартфон' }
const SCRIPT_PAGES: BreakdownElement = { id: 'be-pages', category: 'props', name: 'Распечатки сценария' }

export const DEMO_SCENES: DemoSceneSpec[] = [
  // ── АКТ I — Завязка ──
  {
    id: 'demo-s01', number: '1',
    header: '1. ИНТ. КВАРТИРА МАРКА — НОЧЬ',
    body: `Три ночи. Сорок вторая версия финала лежит на экране нетронутой.

МАРК
(читает вслух, без выражения)
Она уходит. И дверь закрывается. Точка.

МАРК
Нет. Не точка. Многоточие.

Он выделяет абзац и удаляет. Печатает заново. Удаляет. На столе — три пустых чашки и распечатка с красными пометками.`,
    synopsis: 'Марк застрял на финале сценария — сорок вторая версия, три часа ночи.',
    draftStatus: 'rework',
    colorTag: 'pink',
    breakdownElements: [SCRIPT_PAGES, COFFEE],
  },
  {
    id: 'demo-s02', number: '2',
    header: '2. ЭКСТ. УЛИЦА У ТРАНСПОРТНОЙ — УТРО',
    body: `МАРК идёт на остановку, прижимая к уху телефон. Туман, мокрый асфальт.

МАРК
Елена, я не могу. Финал не работает, а без финала — всё остальное мусор.

ЕЛЕНА (З.К.)
Марк, а ты пробовал его не писать?

МАРК
То есть?

ЕЛЕНА (З.К.)
То есть убрать. Сцены — это кирпичи. Иногда здание держится на одном кирпиче, который ты выбросил.`,
    synopsis: 'Марк звонит Елене и слышит неожиданный совет: может, финал надо убрать.',
    draftStatus: 'rework',
    breakdownElements: [PHONE],
  },
  {
    id: 'demo-s03', number: '3',
    header: '3. ИНТ. КАФЕ «ПРОМЕНАД» — ДЕНЬ',
    body: `КАФЕ. Марк и Елена за столиком у окна. Между ними — планшет с карточками.

ЕЛЕНА
Я пересчитала твои сцены. У тебя пять разных финалов в одном сценарии — по одному на каждое настроение.

МАРК
Значит, оставляем один?

ЕЛЕНА
Значит, оставляешь тот, который не даёт тебе спать. Остальные — в корзину, не в «на доработку».

МАРК
(вздыхает)
Я боюсь, что без них сценарий станет честнее. А честный сценарий никто не купит.

ЕЛЕНА
(усмехается)
Вот и работай над страхом, а не над текстом.`,
    synopsis: 'В кафе Елена разбирает структуру сценария Марка и называет его главную проблему.',
    draftStatus: 'wip',
    colorTag: 'blue',
    status: 'shot',
    shootDayNumber: 1,
    breakdownElements: [COFFEE],
  },
  {
    id: 'demo-s04', number: '4',
    header: '4. ИНТ. КВАРТИРА МАРКА — ВЕЧЕР',
    body: `МАРК один за столом. На экране — не сценарий, а пустой рабочий стол.

МАРК
(тихо)
Ладно. Допустим, я прав. Тогда почему я снова открываю этот файл?

Телефон вибрирует. На экране — уведомление: «Киноплан: ваше первое рабочее пространство готово».`,
    synopsis: 'Марк в растерянности открывает приложение «Киноплан» впервые.',
    draftStatus: 'wip',
    isBookmarked: true,
    bookmarkLabel: 'Знакомство',
    breakdownElements: [PHONE],
  },
  {
    id: 'demo-s05', number: '5',
    header: '5. ИНТ. КВАРТИРА МАРКА — НОЧЬ',
    body: `Марк кликает «Новый проект». Экран не мигает, не глючит — просто открывается чистая страница с полями.

МАРК
(удивлённо)
Так просто? Ни установки, ни активаций?

Он вписывает название — «Последняя правка» — и нажимает «Создать сценарий».

МАРК
Ну что ж. Посмотрим, что ты умеешь.

ЗАТЕМНЕНИЕ.`,
    synopsis: 'Марк создаёт проект «Последняя правка» — и начинает знакомство с приложением.',
    draftStatus: 'review',
    isBookmarked: true,
    bookmarkLabel: 'Старт',
    breakdownElements: [LAPTOP],
  },

  // ── АКТ II — Развитие ──
  {
    id: 'demo-s06', number: '6',
    header: '6. ИНТ. КВАРТИРА МАРКА — ДЕНЬ',
    body: `Утро. Марк вставляет текст сценария в редактор — и видит, как он сам раскладывается по блокам.

МАРК
(перед экраном)
Шапки, реплики, ремарки... Он сам понял, где что?

В навигаторе слева — пятнадцать сцен списком. Марк кликает на третью — редактор прыгает к ней.

МАРК
Так. Это уже лучше, чем Word.`,
    synopsis: 'Марк вставляет сценарий в редактор: блоки распознаются автоматически, навигатор показывает все сцены.',
    draftStatus: 'wip',
    breakdownElements: [LAPTOP],
  },
  {
    id: 'demo-s07', number: '7',
    header: '7. ИНТ. КВАРТИРА МАРКА — ДЕНЬ',
    body: `Марк переключается на вкладку «Карточки». Перед ним — доска с карточками сцен.

Он перетаскивает карточку пятой сцены между четвёртой и шестой. Связь «до/после» перерисовывается.

МАРК
Так вот оно как... Структура — это не список, это карта.

Он добавляет подпись к связи: «здесь герой ещё не знает правды».`,
    synopsis: 'На доске карточек Марк впервые видит историю как пространственную структуру, а не текст.',
    draftStatus: 'wip',
    breakdownElements: [LAPTOP],
  },
  {
    id: 'demo-s08', number: '8',
    header: '8. ИНТ. КВАРТИРА МАРКА — ВЕЧЕР',
    body: `Вкладка «Разработка». Марк заводит карточки персонажей — и заполняет поля, которых у него никогда не было.

МАРК
Желание... Страх... Секрет... Так, для Марка — желание: дописать. Страх: что сценарий mediocre.

Он указывает желание Елены: «чтобы Марк не разрушил себя». Связывает их отношением «друг».

МАРК
Теперь диалоги пишутся сами. Не текст — а из кого они исходят.`,
    synopsis: 'Марк заполняет библию персонажей — желания, страхи, секреты — и замечает, как меняется письмо.',
    draftStatus: 'review',
    colorTag: 'green',
    breakdownElements: [LAPTOP],
  },
  {
    id: 'demo-s09', number: '9',
    header: '9. ИНТ. КАФЕ «ПРОМЕНАД» — ДЕНЬ',
    body: `ЕЛЕНА приезжает с кофе. Марк поворачивает ноутбук — показывает доску.

ЕЛЕНА
Это что, новый сценарий?

МАРК
Нет. Это та же история. Просто я впервые вижу её целиком.

ЕЛЕНА
(долго смотрит)
Ты убрал финал?

МАРК
Я его не убрал. Я перестал его бояться.

ЕЛЕНА
(поднимает чашку)
Тогда, может, и пить не стоит — работы больше.`,
    synopsis: 'Марк показывает Елене доску карточек. Она сразу видит: финал не убран — он перестал быть страхом.',
    draftStatus: 'review',
    colorTag: 'blue',
    breakdownElements: [COFFEE, LAPTOP],
  },
  {
    id: 'demo-s10', number: '10',
    header: '10. ИНТ. КВАРТИРА МАРКА — НОЧЬ',
    body: `Звонит ПЕТРОВИЧ — старый сценарист, когда-то учивший Марка.

ПЕТРОВИЧ (З.К.)
Марк, слышал, ты опять застрял? Восьмой раз за год — рекорд.

МАРК
Я нашёл кое-что. Программу, которая... раскладывает сценарий как карту.

ПЕТРОВИЧ (З.К.)
Карта? А сцены? У тебя их сколько?

МАРК
Пятнадцать. Раньше я считал главы.

ПЕТРОВИЧ (З.К.)
Вот и ответ. Сценарий — это не главы. Это сцены, которые дышат.`,
    synopsis: 'Петрович звонит и даёт главный урок: сценарий — это сцены, которые дышат, а не главы.',
    draftStatus: 'rework',
    priority: 'high',
    breakdownElements: [PHONE, LAPTOP],
  },

  // ── АКТ III — Финал ──
  {
    id: 'demo-s11', number: '11',
    header: '11. ИНТ. КВАРТИРА МАРКА — ДЕНЬ',
    body: `Марк смотрит на статистику: хронометраж, страницы, темп по актам.

МАРК
(перед экраном)
Первый акт — тридцать страниц. Второй — сорок. Финал — двадцать пять. Так и должно быть?

Он открывает график темпа и видит провал на середине второго акта — там, где история «провисала».

МАРК
Вот оно. Не финал был проблемой. Проблема была здесь — и я её не видел.`,
    synopsis: 'Статистика показывает провал темпа посреди второго акта — проблема не в финале, а в середине.',
    draftStatus: 'review',
    breakdownElements: [LAPTOP],
  },
  {
    id: 'demo-s12', number: '12',
    header: '12. ИНТ. КАФЕ «ПРОМЕНАД» — ВЕЧЕР',
    body: `Марк и Елена за тем же столиком. На этот раз между ними — не планшет, а распечатанный сценарий с правками.

ЕЛЕНА
Читаю. Третья сцена — ты её переписал?

МАРК
Убрал половину. Диалог стал короче — и честнее.

ЕЛЕНА
(читает дальше)
А финал?

МАРК
Финал теперь — это не «она уходит». Это «она остаётся». Я наконец понял, кого мой герой боится потерять.

ЕЛЕНА
(молча ставит штамп «К ПРОЧТЕНИЮ»)
Отправляй. И не смотри в телефон десять дней.`,
    synopsis: 'Финальная вычитка с Еленой: Марк понимает, что финал — это не про уход, а про то, кого он боится потерять.',
    draftStatus: 'done',
    status: 'planned',
    shootDayNumber: 3,
    priority: 'high',
    colorTag: 'yellow',
    breakdownElements: [SCRIPT_PAGES, COFFEE],
  },
  {
    id: 'demo-s13', number: '13',
    header: '13. ИНТ. КВАРТИРА МАРКА — НОЧЬ',
    body: `Марк нажимает «Отправить». Экран показывает прогресс — и вдруг становится тихо.

МАРК
(тихо, с удивлением)
Готово. Сорок третья версия. Или первая?

Он откидывается на спинку кресла. За окном — рассвет. На столе — три пустые чашки, как в первой сцене. Только теперь рядом с ними — чистый лист.

МАРК
Вот и вся разница.`,
    synopsis: 'Марк отправляет финальную версию. Рассвет за окном — и впервые за месяц он спит.',
    draftStatus: 'final',
    isBookmarked: true,
    bookmarkLabel: 'Кульминация',
    status: 'shot',
    shootDayNumber: 4,
    priority: 'high',
    breakdownElements: [COFFEE, LAPTOP],
  },
  {
    id: 'demo-s14', number: '14',
    header: '14. ЭКСТ. НАБЕРЕЖНАЯ — УТРО',
    body: `Марк гуляет с термосом. Телефон вибрирует — незнакомый номер.

МАРК
(отвечает)
Да?

МАША (З.К.)
Здравствуйте. Это Маша. Я... я читала ваш сценарий. Тот, что про «Киноплан». Можно я задам глупый вопрос?

МАРК
(улыбается)
Давайте. Глупых вопросов не бывает — бывают честные.

МАША (З.К.)
А можно я приду к вам и посмотрю, как вы работаете? Я застряла на первой сцене уже месяц.`,
    synopsis: 'Молодая сценаристка Маша звонит Марку — она застряла на первой сцене и просит показать, как он работает.',
    draftStatus: 'final',
    colorTag: 'green',
    breakdownElements: [PHONE, COFFEE],
  },
  {
    id: 'demo-s15', number: '15',
    header: '15. ИНТ. КВАРТИРА МАРКА — ДЕНЬ',
    body: `Маша сидит рядом — с блокнотом и телефоном. Марк показывает свой рабочий стол.

МАША
А это что? «Разработка»?

МАРК
Это библия персонажей. Здесь каждый герой знает, чего хочет — даже если ты ещё не знаешь.

МАША
А карточки?

МАРК
История как карта. Видишь — вот завязка, вот поворот, вот финал. И между ними — только то, что дышит.

Маша записывает. Марк смотрит на неё — и видит себя год назад.

МАРК
(тихо)
Добро пожаловать в «Киноплан». Дальше будет интереснее.

ЗАТЕМНЕНИЕ.`,
    synopsis: 'Марк учит Машу работать в «Киноплане» — и понимает, что история только начинается.',
    draftStatus: 'done',
    isBookmarked: true,
    bookmarkLabel: 'Финал',
    status: 'not_planned',
    breakdownElements: [LAPTOP],
  },
]

// ─── Производные данные ───────────────────────────────────────────────────

function sceneType(header: string): Scene['type'] {
  if (/ИНТ-ЭКСТ|ИНТ\/ЭКСТ|НАТ\/ИНТ|ИНТ\/НАТ/.test(header)) return 'ИНТ-ЭКСТ'
  if (/ЭКСТ|НАТ/.test(header)) return 'ЭКСТ'
  if (/ПАВ/.test(header)) return 'ПАВ'
  return 'ИНТ'
}

function sceneLocation(header: string): { location: string; time: string } {
  // «1. ИНТ. КВАРТИРА МАРКА — НОЧЬ» → локация + время
  const m = header.match(/—\s*(.+)$/)
  const tail = m ? m[1].trim() : ''
  const loc = header
    .replace(/^\d+(-[\dА-Яа-я]+)?\.\s*/, '')
    .replace(/\s*—\s*.+$/, '')
    .replace(/^(ИНТ-ЭКСТ|ИНТ\/ЭКСТ|ИНТ-НАТ|ИНТ\/НАТ|ИНТ\/ЭКСТ|ИНТ|ЭКСТ|ПАВ|НАТ)\.\s*/i, '')
    .trim()
  return { location: loc.toUpperCase(), time: tail.toUpperCase() }
}

/** Scene[] для script.scenes — метаданные; pages/duration/duration пересчитает merge при открытии */
export function buildDemoScenes(): Scene[] {
  return DEMO_SCENES.map((spec, i) => {
    const { location, time } = sceneLocation(spec.header)
    return {
      id: spec.id,
      number: spec.number,
      type: sceneType(spec.header),
      location,
      time,
      timeOfDay: /НОЧЬ/.test(time) ? 'NIGHT' : /УТРО|РАССВЕТ/.test(time) ? 'DAWN' : /ВЕЧЕР|ЗАКАТ/.test(time) ? 'DUSK' : 'DAY',
      cast: [],
      dialogCharacters: [],
      synopsis: spec.synopsis,
      pages: 0.5 + (i % 3) * 0.25,
      duration: 120 + i * 30,
      order: i,
      draftStatus: spec.draftStatus,
      colorTag: spec.colorTag,
      isBookmarked: spec.isBookmarked,
      bookmarkLabel: spec.bookmarkLabel,
      status: spec.status,
      shootDayNumber: spec.shootDayNumber,
      priority: spec.priority,
      productionNotes: spec.productionNotes,
      breakdownElements: spec.breakdownElements,
    } as Scene
  })
}

/** Полный HTML контента редактора: шапки с data-scene-id + распарсенные тела */
export function buildDemoContent(): string {
  return DEMO_SCENES.map((spec) => {
    const header = `<div data-type="scene-header" data-scene-id="${spec.id}">${spec.header}</div>`
    const body = blocksToHtml(parseScreenplayText(spec.body))
    return `${header}\n${body}`
  }).join('\n')
}

export function buildDemoActMarkers(): Record<string, string> {
  return {
    act2: 'demo-s06',   // вход во 2-й акт — Марк осваивает Текст
    mid: 'demo-s10',    // поворот — звонок Петровича
    climax: 'demo-s13', // кульминация — отправка финала
  }
}

export function buildDemoGroups(): SceneGroup[] {
  const byAct = (nums: number[]) => nums.map((n) => `demo-s${String(n).padStart(2, '0')}`)
  return [
    { id: 'grp-act1', name: 'Акт I — Завязка', color: '#3b82f6', sceneIds: byAct([1, 2, 3, 4, 5]) },
    { id: 'grp-act2', name: 'Акт II — Развитие', color: '#f59e0b', sceneIds: byAct([6, 7, 8, 9, 10]) },
    { id: 'grp-act3', name: 'Акт III — Финал', color: '#22c55e', sceneIds: byAct([11, 12, 13, 14, 15]) },
  ]
}

export function buildDemoLinks(): SceneLink[] {
  return [
    { id: 'lnk-1', from: 'demo-s04', to: 'demo-s05', label: 'открывает «Киноплан»' },
    { id: 'lnk-2', from: 'demo-s05', to: 'demo-s06', label: 'вставляет текст' },
    { id: 'lnk-3', from: 'demo-s09', to: 'demo-s10', label: 'совет Петровича' },
    { id: 'lnk-4', from: 'demo-s12', to: 'demo-s13', label: 'отправка финала' },
    { id: 'lnk-5', from: 'demo-s13', to: 'demo-s14', label: 'звонок Маши' },
    { id: 'lnk-6', from: 'demo-s14', to: 'demo-s15', label: 'передаёт опыт' },
  ]
}

export function buildDemoTitlePage(): TitlePage {
  return {
    title: 'Последняя правка',
    writtenBy: 'Демо-автор',
    basedOn: '',
    director: '',
    company: 'KinoPlan Demo',
    email: '',
    phone: '',
    address: '',
    draftNumber: 'Демо',
    date: new Date().toISOString().slice(0, 10),
    print: true,
  }
}

export function buildDemoCharacters(projectId: string): Character[] {
  return [
    { id: 'char-mark', projectId, name: 'МАРК', description: 'Сценарист, 38 лет. Застрял на финале.', sceneCount: 13 },
    { id: 'char-elena', projectId, name: 'ЕЛЕНА', description: 'Редактор/подруга. Видит структуру там, где Марк видит хаос.', sceneCount: 4 },
    { id: 'char-petrovich', projectId, name: 'ПЕТРОВИЧ', description: 'Наставник Марка, старый сценарист.', sceneCount: 1 },
    { id: 'char-masha', projectId, name: 'МАША', description: 'Начинающий сценарист. Застряла на первой сцене.', sceneCount: 2 },
  ]
}

// ─── Разработка (DevelopmentView) ─────────────────────────────────────────

const ch = (id: string, name: string, type: DevCharacter['type'], over: Partial<DevCharacter> = {}): DevCharacter => ({
  id, name, type, ...over,
})

export function buildDemoDevelopment(): ProjectDevelopment {
  const characters: DevCharacter[] = [
    ch('dch-mark', 'МАРК', 'main', {
      age: '38', profession: 'Сценарист',
      appearance: 'Тёмная щетина, мешки под глазами, всегда с термосом',
      temperament: 'Ироничный, упрямый, талантливый, но боится чистого листа',
      desire: 'Дописать сценарий «Последняя правка» и отправить его',
      fear: 'Что без финала история станет «честной» — а честное никто не покупает',
      secret: 'Три года назад сжёг свой первый сценарий — до сих пор не признался Елене',
      conflict: 'Внутренний — страх провала vs жажда признания; внешний — дедлайн продюсера',
      arc: 'От страха перед чистым листом — к принятию структуры и передаче опыта',
      relationships: [
        { id: 'rel-mark-elena', targetId: 'dch-elena', type: 'friend', note: 'редактор и лучший друг' },
        { id: 'rel-mark-petro', targetId: 'dch-petrovich', type: 'mentor', note: 'ученик и наставник' },
        { id: 'rel-mark-masha', targetId: 'dch-masha', type: 'mentor', note: 'передаёт опыт' },
      ],
    }),
    ch('dch-elena', 'ЕЛЕНА', 'secondary', {
      age: '34', profession: 'Редактор, сценарный продюсер',
      appearance: 'Строгая элегантность, всегда с красной пометкой в руке',
      temperament: 'Прямолинейная, остроумная, видит структуру сквозь хаос',
      desire: 'Чтобы Марк перестал страдать и начал работать',
      fear: 'Что Марк снова сожжёт сценарий — как три года назад',
      secret: 'Знает о сожжённом сценарии, но молчит — ждёт, когда Марк сам признается',
      conflict: 'Хочет помочь, но не хочет быть «ещё одним, кто давит»',
      arc: 'От наблюдателя — к соавтору, которая верит в него до конца',
      relationships: [
        { id: 'rel-elena-mark', targetId: 'dch-mark', type: 'friend', note: 'лучший друг и редактор' },
        { id: 'rel-elena-petro', targetId: 'dch-petrovich', type: 'colleague', note: 'давние коллеги' },
      ],
    }),
    ch('dch-petrovich', 'ПЕТРОВИЧ', 'secondary', {
      age: '67', profession: 'Сценарист, педагог',
      appearance: 'Седая борода, свитер, всегда с блокнотом',
      temperament: 'Мудрый, ироничный, не терпит жалоб',
      desire: 'Передать опыт следующему поколению',
      fear: 'Что кино dying и никто не учит молодых правильно',
      secret: 'Его первый сценарий тоже не купили — 40 лет назад',
      conflict: 'Знает ответ, но должен дать ученику самому дойти',
      arc: 'Голос прошлого — помогает Марку увидеть то, что было всегда перед глазами',
      relationships: [
        { id: 'rel-petro-mark', targetId: 'dch-mark', type: 'mentor', note: 'ученик' },
        { id: 'rel-petro-elena', targetId: 'dch-elena', type: 'colleague', note: 'бывшие коллеги' },
      ],
    }),
    ch('dch-masha', 'МАША', 'episodic', {
      age: '24', profession: 'Начинающий сценарист',
      appearance: 'Молодая, с тетрадью, наивная, но голодная до знаний',
      temperament: 'Энтузиастичная, быстро загорается, легко теряет веру',
      desire: 'Написать первый сценарий и не бросить его',
      fear: 'Что она недостаточно талантлива',
      secret: 'Уже три раза начинала и бросала — стыдится этого',
      conflict: 'Внутренний — самозванец vs амбиции; внешний — нет наставника',
      arc: 'От застрявшей новичка — к тому, кто видит путь вперёд',
      relationships: [
        { id: 'rel-masha-mark', targetId: 'dch-mark', type: 'mentor', note: 'ученик' },
        { id: 'rel-masha-elena', targetId: 'dch-elena', type: 'other', note: 'фанатка её сценариев' },
      ],
    }),
  ]

  const locations: DevLocation[] = [
    { id: 'dloc-flat', name: 'КВАРТИРА МАРКА', description: 'Типовая квартира сценариста: завалена распечатками, три монитора, термос всегда полный.', atmosphere: 'Уютный хаос, место рождения и смерти идей', order: 0, sceneIds: ['demo-s01', 'demo-s02', 'demo-s04', 'demo-s05', 'demo-s06', 'demo-s07', 'demo-s08', 'demo-s10', 'demo-s11', 'demo-s13', 'demo-s15'] },
    { id: 'dloc-cafe', name: 'КАФЕ «ПРОМЕНАД»', description: 'Уютное кафе у окна, где Марк и Елена обсуждают сценарий.', atmosphere: 'Тёплое, с запахом кофе и искренними разговорами', order: 1, sceneIds: ['demo-s03', 'demo-s09', 'demo-s12'] },
    { id: 'dloc-quay', name: 'НАБЕРЕЖНАЯ', description: 'Городская набережная — место прогулок и важных звонков.', atmosphere: 'Свежий воздух, открытые горизонты, пространство для мыслей', order: 2, sceneIds: ['demo-s14'] },
    { id: 'dloc-street', name: 'УЛИЦА У ТРАНСПОРТНОЙ', description: 'Остановка, где Марк разговаривает по телефону с Еленой.', atmosphere: 'Утренний туман, город просыпается', order: 3, sceneIds: ['demo-s02'] },
  ]

  return {
    characters,
    locations,
    synopsis: {
      logline: 'Сценарист, застрявший на финале, находит приложение, которое показывает историю как карту — и учится видеть её целиком.',
      synopsis: 'Марк Тридцать восемь, сценарист. Три года пишет «Последнюю правку» — и застрял на финале: пять версий, ни одна не работает. Елена, его редактор и лучший друг, советует не писать финал, а убрать его. Марк в отчаянии открывает «Киноплан» — и впервые видит свой сценарий не как текст, а как пространство: сцены, карточки, связи, персонажи с желаниями и страхами. Под руководством Петровича, старого наставника, и при поддержке Елены Марк переписывает историю — и понимает, что проблема была не в финале, а в провале темпа посреди второго акта. Он отправляет сценарий и получает первый звонок — от Маши, начинающего сценариста, которая застряла на первой сцене. Марк учит её работать — и история продолжается.',
      notes: 'Демо-проект для знакомства с KinoPlan. Все имена и сюжеты вымышлены.',
    },
    folders: [
      { id: 'df-main', name: 'Главные герои', color: '#3b82f6', kind: 'chars', itemIds: ['dch-mark', 'dch-elena', 'dch-petrovich'] },
      { id: 'df-episodic', name: 'Второстепенные', color: '#f59e0b', kind: 'chars', itemIds: ['dch-masha'] },
      { id: 'df-interiors', name: 'Интерьеры', color: '#22c55e', kind: 'locs', itemIds: ['dloc-flat', 'dloc-cafe'] },
      { id: 'df-exteriors', name: 'Экстерьеры', color: '#a855f7', kind: 'locs', itemIds: ['dloc-quay', 'dloc-street'] },
    ],
  }
}

// ─── Проект и сценарий ────────────────────────────────────────────────────

/** Кастомный статус для демо — показывает, что статусы расширяемы */
export const DEMO_CUSTOM_STATUSES: DraftStatus[] = [
  { id: 'approved', label: 'Утверждено автором', color: '#22d3ee', weight: 100 },
]

export function buildDemoProjectData(): Partial<Project> {
  return {
    name: 'Демо: «Последняя правка»',
    description: 'Учебный проект: сценарист Марк находит «Киноплан» и учится видеть историю как карту. Создан для демонстрации возможностей KinoPlan.',
    type: 'film',
    status: 'preproduction',
    dailyOutput: 5,
    shootingGroups: 1,
    plannedShootingDays: 7,
    totalDuration: 15,
    tags: ['демо', 'учебный'],
    development: buildDemoDevelopment(),
    draftStatuses: DEMO_CUSTOM_STATUSES,
    storyDays: true,
    // T-351: при первом открытии демо-проекта запускается интерактивный тур
    demoTourPending: true,
  }
}
