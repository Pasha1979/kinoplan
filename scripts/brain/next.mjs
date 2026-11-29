// brain:next (T-199 → T-265) — «что дальше»: скоринг вместо сортировки по приоритету.
// Веса: 🔄-начатое и просроченные 🔁 в топ (заверши начатое) · модуль СЕЙЧАС-фокуса ×2 ·
// «вне TARGET» понижен · при пустом/выполненном СЕЙЧАС — кандидаты на новый фокус.
import {readFileSync,existsSync} from 'fs';
import {getRole,roleLabel,moduleMatches} from './lib/role.mjs';

const EX='_ai_workspace/_extracted';
const DAY=864e5;
const rows=(md,rx)=>md.split('\n').filter(l=>rx.test(l));
const cell=(l,i)=>(l.split(/(?<!\\)\|/).map(s=>s.trim())[i]||'');
const pNum=p=>{const m=(p.match(/P(\d)/)||[])[1];return m?+m:9};
const ddmmyyyy=s=>{const m=s.match(/(\d{2})\.(\d{2})\.(\d{4})/);return m?Date.parse(`${m[3]}-${m[2]}-${m[1]}`):0};

// СЕЙЧАС-фокус: модули из таблицы «## 🔴 СЕЙЧАС» плана + признак «весь фокус выполнен»
export function seychasFocus(planMd){
  const m=planMd.match(/## 🔴 СЕЙЧАС[\s\S]*?(?=\n## |\n<!-- |$)/);
  if(!m)return {mods:new Set(),allDone:false,found:false};
  const tbl=m[0].split('\n').filter(l=>/^\s*\|/.test(l));
  const mods=new Set(),statuses=[];
  for(const l of tbl){
    const mod=cell(l,3);
    if(mod&&!/модул/i.test(mod))mods.add(mod.toLowerCase());
    if(/✅/.test(l))statuses.push('✅');
    else if(/[🔄📅🔁]/.test(l))statuses.push('open');
  }
  return {mods,allDone:statuses.length>0&&!statuses.includes('open'),found:true};
}

// Скоринг задачи: чем меньше score — тем выше в очереди
export function scoreTask(t,{focus=new Set(),inTargetFn=()=>true,now=Date.now()}={}){
  let s=pNum(t.prio)*10;
  const flags=[];
  if(t.status.startsWith('🔄')){s-=15;flags.push('в работе — заверши начатое');}
  const dm=t.status.match(/^🔁 до (\d{2}\.\d{2}\.\d{4})/);
  if(dm&&ddmmyyyy(dm[1])<now){s-=30;flags.push('🔁 просрочена');}
  const dl=ddmmyyyy(cell(t.raw||'',10));
  if(dl&&dl<now&&!t.status.startsWith('✅')){s-=20;flags.push('⏰ дедлайн прошёл');}
  if(focus.size&&[...focus].some(f=>f.length>3&&t.mod.toLowerCase().includes(f))){s-=10;flags.push('фокус СЕЙЧАС');}
  if(!inTargetFn(t.mod)){s+=5;flags.push('вне TARGET');}
  return {score:s,flags};
}

export function rankTasks(tasksMd,{role='superadmin',planMd='',target='',now=Date.now()}={}){
  const {mods,allDone}=seychasFocus(planMd);
  const inTarget=mod=>mod.includes('мозг')||mod.split(/[/\s]+/).some(w=>w.length>3&&target.includes(w));
  const ready=rows(tasksMd,/^\|\s*T-\d+/)
    .map(l=>({raw:l,id:cell(l,1),name:cell(l,2),title:cell(l,3),status:cell(l,7),prio:cell(l,8),mod:cell(l,6)}))
    .filter(t=>t.status.startsWith('📅')||t.status.startsWith('🔄')||t.status.startsWith('🔁'));
  const scored=ready.map(t=>({...t,...scoreTask(t,{focus:mods,inTargetFn:inTarget,now})}));
  scored.sort((a,b)=>a.score-b.score||a.id.localeCompare(b.id,undefined,{numeric:true}));
  const mine=scored.filter(t=>moduleMatches(t.mod,role));
  return {queue:mine.length?mine:scored,drift:scored.filter(t=>!inTarget(t.mod)),focus:{mods,allDone},total:scored.length};
}

if(process.argv[1]&&process.argv[1].endsWith('next.mjs')){
  const tasksMd=readFileSync(`${EX}/tasks.md`,'utf8');
  const planMd=existsSync('_ai_workspace/v4/01_ПЛАН.md')?readFileSync('_ai_workspace/v4/01_ПЛАН.md','utf8'):'';
  const target=existsSync('_ai_workspace/v4/TARGET_STATE.md')?readFileSync('_ai_workspace/v4/TARGET_STATE.md','utf8').toLowerCase():'';
  const role=getRole();
  const {queue,drift,focus,total}=rankTasks(tasksMd,{role,planMd,target});
  const openQ=rows(readFileSync(`${EX}/questions.md`,'utf8'),/^\|\s*Q-\d+/)
    .filter(l=>!cell(l,7).startsWith('✅')).map(l=>({id:cell(l,1),essence:cell(l,3)}));

  console.log(`🎯 ЧТО ДАЛЬШЕ — роль: ${roleLabel(role)}${role==='superadmin'?' (видит всё)':''}\n`);
  if(focus.allDone)console.log('  ⚠️ СЕЙЧАС полностью выполнен — выбери новый фокус из кандидатов ниже.\n');
  if(!queue.length)console.log('  В плане пусто — всё сделано или ждёт новых задач.');
  else queue.slice(0,5).forEach((t,i)=>{
    const f=t.flags.length?`  · ${t.flags.join(', ')}`:'';
    console.log(`  ${i+1}. ${t.id} [${t.prio||'—'}] ${t.name.slice(0,95)}${t.name.length>95?'…':''}${f}`);
  });
  if(total>5)console.log(`  … ещё ${total-5} в очереди (всего ${total})`);
  if(drift.length)console.log(`\n🧭 Дрейф скоупа: ${drift.length} задач вне TARGET_STATE — ${drift.slice(0,5).map(t=>t.id).join(', ')}${drift.length>5?'…':''}`);
  console.log('\n❓ Открытые вопросы (ждут твоего решения)');
  if(!openQ.length)console.log('  Вопросов нет — реестр чист.');
  else openQ.forEach(q=>console.log(`  · ${q.id}: ${q.essence}`));
  console.log('\nКоманда по запросу: npm run brain:next');
}
