// check-coverage (T-195, I-183): авто-проверка полноты реестров — «ноль-потерь навсегда».
// WARNING-only (R-90): никогда не блокирует гейт, только подсвечивает.
// Проверки: принятые P1/P2-идеи имеют T-ID; ✅-задачи имеют доказательство; протухшие 🔄 подсвечены.
import {readFileSync,existsSync,readdirSync} from 'fs';
import {join} from 'path';

const DAY=864e5;
const cell=(l,i)=>(l.split(/(?<!\\)\|/).map(s=>s.trim())[i]||'');
export const rows=md=>md.split('\n').filter(l=>/^\|\s*[ITRDLQ]-\d+/.test(l));

// Доказательство у ✅-задачи: хеш коммита, упоминание теста/e2e или файла
const EVIDENCE=/\b[0-9a-f]{7,40}\b|тест|test|e2e|vitest|\.tsx?\b|\.mjs\b|коммит/i;

// T-246: «e2e» как отдельный токен критерия («e2e навигация», «…, e2e», «Тесты/e2e») —
// мета-упоминания («критерий содержит e2e», «e2e-критерий») не считаем.
const E2E_TOKEN=/(^|[\s,\/])e2e($|[\s,\/.,(])/i;

// T-… у которых в таблице плана критерий содержит «e2e».
// Только табличные строки — нарративные упоминания («e2e T-91» в тексте) не считаем.
export function e2eTaskIds(planMd){
  const ids=new Set();
  for(const line of planMd.split('\n')){
    if(!/e2e/i.test(line))continue;
    const c=line.split('|').map(s=>s.trim());
    // «| T-… | название | критерий | …» — критерий в ячейке 3
    const m1=(c[1]||'').match(/^(?:[✅🔄📅⏸️❌]\s*)?(T-\d+)/);
    if(m1&&E2E_TOKEN.test(c[3]||''))ids.add(m1[1]);
    // «| № | …T-… | модуль | критерий | …» (таблица СЕЙЧАС) — критерий в ячейке 4
    const m2=(c[2]||'').match(/T-\d+/);
    if(m2&&E2E_TOKEN.test(c[4]||''))ids.add(m2[0]);
  }
  return ids;
}

export function analyzeCoverage(ideasMd,tasksMd,{now=Date.now(),staleDays=14,planMd='',specTexts=''}={}){
  const warnings=[];
  const taskRows=rows(tasksMd);
  const linkedIds=new Set();
  for(const t of taskRows)
    for(const m of cell(t,9).matchAll(/[ITRDLQ]-\d+/g))linkedIds.add(m[0]);

  // 1. принятые P1/P2-идеи без связанной задачи
  for(const l of rows(ideasMd)){
    const id=cell(l,1),status=cell(l,7),prio=cell(l,8),links=cell(l,9);
    if(!status.startsWith('📅'))continue;
    if(!/^P[12]$/.test(prio))continue;
    if(/T-\d+/.test(links)||linkedIds.has(id))continue;
    warnings.push(`coverage: идея ${id} принята (${prio}) но без задачи T-ID — «${cell(l,3).slice(0,50)}»`);
  }
  // 2. ✅-задачи без доказательства
  for(const l of taskRows){
    if(!cell(l,7).startsWith('✅'))continue;
    if(EVIDENCE.test(l))continue;
    warnings.push(`coverage: задача ${cell(l,1)} ✅ без доказательства (коммит/тест/файл) — «${cell(l,3).slice(0,50)}»`);
  }
  // 3. протухшие 🔄 (в работе дольше staleDays)
  for(const l of taskRows){
    if(!cell(l,7).startsWith('🔄'))continue;
    const age=now-Date.parse(cell(l,5).split('.').reverse().join('-'));
    if(age>staleDays*DAY)
      warnings.push(`coverage: задача ${cell(l,1)} 🔄 протухла — в работе ${Math.round(age/DAY)} дн. (порог ${staleDays})`);
  }
  // 4. ✅-задачи с e2e-критерием, но T-ID не найден в e2e/*.spec.ts (T-246: класс дрейфа T-136/T-137)
  if(planMd||specTexts){
    const e2eIds=e2eTaskIds(planMd);
    for(const l of taskRows){
      if(!cell(l,7).startsWith('✅'))continue;
      const id=cell(l,1);
      if(!e2eIds.has(id)&&!E2E_TOKEN.test(cell(l,3)))continue;
      if(specTexts.includes(id))continue;
      warnings.push(`coverage: задача ${id} ✅ с e2e-критерием, но T-ID не найден в e2e/*.spec.ts — «${cell(l,3).slice(0,50)}»`);
    }
  }
  return warnings;
}

// T-234: кросс-файловая консистентность — ✅-метка у T-ID в таблице плана должна совпадать со статусом в tasks.md
// (класс бага: T-137 был ✅ в quick-wins и 📅 в tasks.md)
export function planConsistency(planMd,tasksMd){
  const done=new Set(),open=new Set();
  for(const l of rows(tasksMd)){
    const id=cell(l,1),st=cell(l,7);
    // ✅ выполнена; ❌ и 🔁 не требуют открытой работы — для консистентности «закрыты»
    if(st.startsWith('✅'))done.add(id);
    else if(!st.startsWith('❌')&&!st.startsWith('🔁'))open.add(id);
  }
  const warns=[];
  for(const line of planMd.split('\n')){
    if(!/^\s*\|/.test(line))continue;
    const ids=[...line.matchAll(/\bT-\d+\b/g)].map(m=>m[0]);
    if(!ids.length)continue;
    const marked=/✅/.test(line);
    for(const id of ids){
      if(marked&&open.has(id))warns.push(`consistency: ${id} ✅ в плане, но не закрыта в tasks.md`);
      if(!marked&&done.has(id))warns.push(`consistency: ${id} ✅ в tasks.md, но без ✅ в плане — «${line.replace(/\|/g,' ').trim().slice(0,50)}»`);
    }
  }
  return warns;
}

// T-239: periodic-задачи — статус «🔁 до DD.MM.YYYY», линт флагает просрочку.
// После прогона задачи дату просто переносят вперёд — механизм без учёта истории.
export function periodicDue(tasksMd,{now=Date.now()}={}){
  const warns=[];
  for(const l of rows(tasksMd)){
    const m=cell(l,7).match(/^🔁 до (\d{2})\.(\d{2})\.(\d{4})/);
    if(m&&Date.parse(`${m[3]}-${m[2]}-${m[1]}`)<now)
      warns.push(`coverage: задача ${cell(l,1)} 🔁 просрочена — срок был ${m[1]}.${m[2]}.${m[3]} — «${cell(l,3).slice(0,50)}»`);
  }
  return warns;
}

// T-233: обратное покрытие — файл/директория src/ без упоминания в реестрах/v4.
// Базовый уровень: имена файлов фиче-уровня (компоненты, сервисы, сторы, хуки).
// Существующие файлы подавлены через coverage.baseline — чек ловит НОВЫЕ.
export function reverseCoverage(srcNames,docsText){
  return srcNames.filter(n=>{
    const base=n.split('/').pop();
    return base&&!docsText.includes(base);
  }).map(n=>`coverage: код ${n} без упоминания в реестрах/v4 — фича без задачи?`);
}

// T-238: настоящие дедлайны — колонка 10 в tasks.md «⏰ DD.MM.YYYY».
// Просроченный дедлайн у незакрытой задачи → warning (не блокирует).
export function deadlineDue(tasksMd,{now=Date.now()}={}){
  const warns=[];
  for(const l of rows(tasksMd)){
    const st=cell(l,7);
    if(st.startsWith('✅')||st.startsWith('❌'))continue;
    const m=cell(l,10).match(/(\d{2})\.(\d{2})\.(\d{4})/);
    if(m&&Date.parse(`${m[3]}-${m[2]}-${m[1]}`)<now)
      warns.push(`coverage: задача ${cell(l,1)} ⏰ дедлайн просрочен — был ${m[1]}.${m[2]}.${m[3]} — «${cell(l,3).slice(0,50)}»`);
  }
  return warns;
}

// T-266: СЕЙЧАС полностью ✅ — фокус не выбран, план не ведёт дальше
export function seychasEmpty(planMd){
  const m=planMd.match(/## 🔴 СЕЙЧАС[\s\S]*?(?=\n## |\n<!-- |$)/);
  if(!m)return [];
  const rows=m[0].split('\n').filter(l=>/^\s*\|/.test(l)&&!/Задача|Модуль/.test(l)&&!/^\s*\|[\s\-|:]+\|?\s*$/.test(l));
  if(!rows.length)return [];
  return rows.every(l=>l.includes('✅'))?['план: секция СЕЙЧАС полностью выполнена — выберите новый фокус']:[];
}

// T-262: план-радар — 📅-задача с приоритетом P1/P2, не упомянутая в плане, легко теряется.
// P3 и ниже — сознательный бэклог, не флагаем. Ключ baseline: «ID:not-in-plan».
export function planOrphans(planMd,tasksMd){
  if(!planMd)return [];
  const warns=[];
  for(const l of rows(tasksMd)){
    if(!cell(l,7).startsWith('📅'))continue;
    if(!/^P[12]$/.test(cell(l,8)))continue;
    const id=cell(l,1);
    if(!planMd.includes(id))
      warns.push(`coverage: задача ${id} 📅 ${cell(l,8)} не в плане — «${cell(l,3).slice(0,50)}»`);
  }
  return warns;
}

// T-269: TODO-радар — // TODO/FIXME/XXX/HACK в src без привязки к задаче.
// Комментарий с T-/I-/D- ID на той же строке = привязан, не флагаем.
// Связка с todo-tree: долг из панели редактора теперь виден мониторингу. Ключ baseline: «файл:todo».
export function todoOrphans(fileTodos){
  const warns=[];
  for(const {file,hits} of fileTodos){
    const unbound=hits.filter(h=>!/\b[ITRDLQ]-\d+/.test(h));
    if(unbound.length)
      warns.push(`coverage: ${file} — ${unbound.length} TODO без привязки к задаче: ${unbound[0].trim().slice(0,60)}`);
  }
  return warns;
}

export function loadConfig(root='.'){
  const p=join(root,'_ai_workspace','brain.config.json');
  if(!existsSync(p))return {};
  try{return JSON.parse(readFileSync(p,'utf8'))}catch{return {}}
}

// T-236: ключ baseline — «ID:тип», чтобы подавить legacy-варнинг, но не новый по той же задаче
export const warningKey=w=>{
  // reverse-варнинги не имеют ID — ключ по имени файла (T-233)
  if(w.includes('без упоминания в реестрах'))
    return `${(w.match(/код (\S+)/)||['','?'])[1]}:reverse`;
  if(w.includes('TODO без привязки'))
    return `${(w.match(/coverage: (\S+)/)||['','?'])[1]}:todo`;
  const id=(w.match(/\b[ITRDLQ]-\d+/)||['?'])[0];
  const kind=w.includes('без доказательства')?'no-evidence':w.includes('принята')?'no-task'
    :w.includes('просрочен')||w.includes('просрочена')?'overdue':w.includes('не в плане')?'not-in-plan'
    :w.includes('протухла')?'stale':w.includes('e2e')?'e2e':'other';
  return `${id}:${kind}`;
};

if(process.argv[1]&&process.argv[1].endsWith('check-coverage.mjs')){
  const EX='_ai_workspace/_extracted';
  const cfg=loadConfig().coverage||{};
  // T-246: контент e2e-спеков + план — для проверки «e2e-критерий → есть spec»
  let specTexts='';
  try{
    for(const f of readdirSync('e2e').filter(f=>f.endsWith('.spec.ts')))
      specTexts+=readFileSync(join('e2e',f),'utf8');
  }catch{/* нет e2e/ — эвристика выключена */}
  const planPath='_ai_workspace/v4/01_ПЛАН.md';
  const all=analyzeCoverage(
    readFileSync(`${EX}/ideas.md`,'utf8'),
    readFileSync(`${EX}/tasks.md`,'utf8'),
    {staleDays:cfg.staleWipDays||14,
     specTexts,
     planMd:existsSync(planPath)?readFileSync(planPath,'utf8'):''});
  // T-234: консистентность статусов план ↔ реестр
  const planText=existsSync(planPath)?readFileSync(planPath,'utf8'):'';
  const tasksText=readFileSync(`${EX}/tasks.md`,'utf8');
  const consistency=planText?planConsistency(planText,tasksText):[];
  // T-239: periodic-задачи 🔁 с просроченным сроком
  const periodic=periodicDue(tasksText);
  // T-262: 📅 P1/P2 задачи вне плана
  const orphans=planOrphans(planText,tasksText);
  // T-238: просроченные дедлайны (колонка 10) + T-266: СЕЙЧАС без открытого фокуса
  const deadlines=deadlineDue(tasksText);
  const seychas=seychasEmpty(planText);
  // T-233: обратное покрытие — src/файлы фиче-уровня vs все реестры и v4-доки
  const SRC_DIRS=['components','store','services','hooks','adapters','lib','pages','layouts','hotkeys','utils','help'];
  let docsText=planText;
  for(const d of [EX,'_ai_workspace/v4'])
    if(existsSync(d))
      for(const f of readdirSync(d).filter(f=>f.endsWith('.md')))docsText+=readFileSync(join(d,f),'utf8');
  const srcNames=[];
  for(const d of SRC_DIRS){
    const p=join('src',d);
    if(!existsSync(p))continue;
    for(const f of readdirSync(p))
      if(/\.(ts|tsx)$/.test(f)&&!/\.(test|spec)\./.test(f))srcNames.push(`${d}/${f.replace(/\.(ts|tsx)$/,'')}`);
  }
  const reverse=reverseCoverage(srcNames,docsText);
  // T-269: TODO-радар — рекурсивный скан src/ на непривязанные TODO/FIXME
  const fileTodos=[];
  (function walk(d){
    for(const e of readdirSync(d,{withFileTypes:true})){
      const p=join(d,e.name);
      if(e.isDirectory()){if(e.name!=='node_modules')walk(p);continue}
      if(!/\.(ts|tsx)$/.test(e.name)||/\.(test|spec)\./.test(e.name))continue;
      const hits=readFileSync(p,'utf8').split('\n').filter(l=>/\b(TODO|FIXME|XXX|HACK)\b/.test(l));
      if(hits.length)fileTodos.push({file:p.replace(/\\/g,'/'),hits});
    }
  })('src');
  const todos=todoOrphans(fileTodos);
  // T-236: baseline — legacy-варнинги подавлены, показываем только новые
  const baseline=new Set(cfg.baseline||[]);
  const pool=[...all,...reverse];
  const fresh=pool.filter(w=>!baseline.has(warningKey(w)));
  const suppressed=pool.length-fresh.length;
  const warnings=[...fresh,...consistency,...periodic,...orphans,...deadlines,...seychas,...todos];
  if(!warnings.length&&!suppressed)console.log('✅ check-coverage: покрытие полное — принятые идеи имеют задачи, ✅ с доказательствами, 🔄 свежие');
  else{
    console.log(`⚠️ check-coverage: ${warnings.length} предупреждений${suppressed?` (+${suppressed} baselined — см. brain.config.json)`:''} (не блокирует):`);
    warnings.forEach(w=>console.log('   ⚠️ '+w));
  }
}
