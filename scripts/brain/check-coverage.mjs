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
    const id=cell(l,1);
    (cell(l,7).startsWith('✅')?done:open).add(id);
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

export function loadConfig(root='.'){
  const p=join(root,'_ai_workspace','brain.config.json');
  if(!existsSync(p))return {};
  try{return JSON.parse(readFileSync(p,'utf8'))}catch{return {}}
}

// T-236: ключ baseline — «ID:тип», чтобы подавить legacy-варнинг, но не новый по той же задаче
export const warningKey=w=>{
  const id=(w.match(/\b[ITRDLQ]-\d+/)||['?'])[0];
  const kind=w.includes('без доказательства')?'no-evidence':w.includes('принята')?'no-task'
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
  const consistency=planText?planConsistency(planText,readFileSync(`${EX}/tasks.md`,'utf8')):[];
  // T-236: baseline — legacy-варнинги подавлены, показываем только новые
  const baseline=new Set(cfg.baseline||[]);
  const fresh=all.filter(w=>!baseline.has(warningKey(w)));
  const suppressed=all.length-fresh.length;
  const warnings=[...fresh,...consistency];
  if(!warnings.length&&!suppressed)console.log('✅ check-coverage: покрытие полное — принятые идеи имеют задачи, ✅ с доказательствами, 🔄 свежие');
  else{
    console.log(`⚠️ check-coverage: ${warnings.length} предупреждений${suppressed?` (+${suppressed} baselined — см. brain.config.json)`:''} (не блокирует):`);
    warnings.forEach(w=>console.log('   ⚠️ '+w));
  }
}
