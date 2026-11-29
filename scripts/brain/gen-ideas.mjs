#!/usr/bin/env node
// gen-ideas: 05_ИДЕИ.md — автоген-индекс из _extracted/ideas.md (группировка по модулям)
// полные цитаты и метаданные — в _extracted/ideas.md; здесь дайджест: ID + суть + статус + источник
import {readFileSync,writeFileSync} from 'fs';
const EX='_ai_workspace/_extracted';
const rows=readFileSync(`${EX}/ideas.md`,'utf8').split('\n').filter(l=>/^\|\s*I-\d+/.test(l));
const cell=(l,i)=>(l.split('|').map(s=>s.trim())[i]||'');
const groups=new Map();
for(const l of rows){
 const mod=cell(l,6)||'прочее';
 if(!groups.has(mod))groups.set(mod,[]);
 groups.get(mod).push(l);
}
// порядок групп: ядро продукта → модули → прочее; внутри — по номеру ID
const order=['сценарий','карточки','разработка','статистика','разбивка','экспорт','визия','интеграции','dashboard','планирование','умное управление'];
const keys=[...groups.keys()].sort((a,b)=>{
 const ia=order.indexOf(a),ib=order.indexOf(b);
 return (ia<0?99:ia)-(ib<0?99:ib)||a.localeCompare(b,'ru');
});
const num=l=>+cell(l,1).replace(/\D/g,'');
const date=new Date().toISOString().slice(0,10);
let md=`# 05 · ИДЕИ — индекс (автогенерируемый — НЕ редактировать руками)
> Сгенерировано scripts/brain/gen-ideas.mjs · ${date} · ${rows.length} идей · Полные цитаты/источники/дубли: _extracted/ideas.md
> Обновить: npm run brain:ideas

`;
for(const k of keys){
 md+=`## ${k[0].toUpperCase()+k.slice(1)} (${groups.get(k).length})\n`;
 for(const l of groups.get(k).sort((a,b)=>num(a)-num(b)))
  md+=`| ${cell(l,1)} | ${cell(l,3)} | ${cell(l,7)} | ${cell(l,4).slice(0,45)} |\n`;
 md+='\n';
}
writeFileSync('_ai_workspace/v4/05_ИДЕИ.md',md);
console.log(`✅ 05_ИДЕИ: ${rows.length} идей · ${keys.length} модулей · ${md.length} символов`);

// T-264: автоген-раздел «Идеи по модулям» в 01_ПЛАН.md — каждая записанная идея
// автоматически видима в дереве плана своего модуля (не ждёт вердикта).
// Закрытые (✅/❌) не показываем; маркеры AUTOGEN — заменяется целиком при регене.
const PLAN='_ai_workspace/v4/01_ПЛАН.md';
const open=rows.filter(l=>{const s=cell(l,7);return !s.startsWith('✅')&&!s.startsWith('❌')});
const openGroups=new Map();
for(const l of open){
  const m=cell(l,6)||'прочее';
  if(!openGroups.has(m))openGroups.set(m,[]);
  openGroups.get(m).push(l);
}
const openKeys=[...openGroups.keys()].sort((a,b)=>{
  const ia=order.indexOf(a),ib=order.indexOf(b);
  return (ia<0?99:ia)-(ib<0?99:ib)||a.localeCompare(b,'ru');
});
let block=`<!-- AUTOGEN:IDEAS — не редактировать руками, генерируется gen-ideas.mjs -->
## 💡 ИДЕИ ПО МОДУЛЯМ (автоген · ${open.length} открытых · закрытые скрыты)
> Каждая идея из чата записывается в реестр и появляется здесь автоматически.
> Вердикт пользователя превращает идею в задачу (📅) — тогда она идёт в таблицы выше.
`;
for(const k of openKeys){
  block+=`\n### ${k[0].toUpperCase()+k.slice(1)}\n`;
  for(const l of openGroups.get(k).sort((a,b)=>num(a)-num(b)))
    block+=`- **${cell(l,1)}** ${cell(l,3)} ${cell(l,7)}\n`;
}
block+='\n<!-- /AUTOGEN:IDEAS -->\n';
const plan=readFileSync(PLAN,'utf8');
const re=/<!-- AUTOGEN:IDEAS[\s\S]*?<!-- \/AUTOGEN:IDEAS -->\n?/;
const next=re.test(plan)?plan.replace(re,block):plan.trimEnd()+'\n\n'+block;
writeFileSync(PLAN,next);
console.log(`✅ План ← идеи по модулям: ${open.length} открытых · ${openKeys.length} модулей`);
