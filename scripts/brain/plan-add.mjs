#!/usr/bin/env node
/**
 * brain:plan <T-ID> <раздел> — вставка задачи в таблицу раздела 01_ПЛАН.md (T-262).
 * Раздел = текст ###-заголовка (поиск по вхождению, регистр не важен):
 *   node scripts/brain/plan-add.mjs T-31 "Сценарий/Форматы"
 * Строка берёт суть и связи из tasks.md; критерий «—» заполнить вручную.
 * Коды: 0 ok · 1 usage · 2 раздел/задача не найдены · 3 уже в плане
 */
import {readFileSync,writeFileSync} from 'fs';
import {join} from 'path';

const ROOT=join(import.meta.dirname,'..','..');
const PLAN=join(ROOT,'_ai_workspace','v4','01_ПЛАН.md');
const TASKS=join(ROOT,'_ai_workspace','_extracted','tasks.md');
const cell=(l,i)=>(l.split(/(?<!\\)\|/).map(s=>s.trim())[i]||'');

const [tid,section]=process.argv.slice(2);
if(!tid||!section){
  console.error('Использование: node scripts/brain/plan-add.mjs <T-ID> "<раздел плана>"');
  process.exit(1);
}
const plan=readFileSync(PLAN,'utf8');
if(plan.includes(tid)){console.log(`= ${tid} уже упомянут в плане`);process.exit(3)}

const row=readFileSync(TASKS,'utf8').split('\n').find(l=>new RegExp(`^\\|\\s*${tid}\\s*\\|`).test(l));
if(!row){console.error(`${tid} не найдена в tasks.md`);process.exit(2)}
const gist=cell(row,3)||cell(row,2);
const links=cell(row,9);

const lines=plan.split('\n');
const head=lines.findIndex(l=>/^#{2,3}\s/.test(l)&&l.toLowerCase().includes(section.toLowerCase()));
if(head<0){
  const names=lines.filter(l=>/^#{2,3}\s/.test(l)).map(l=>l.trim());
  console.error(`Раздел «${section}» не найден. Есть:\n${names.join('\n')}`);
  process.exit(2);
}
// последняя строка таблицы после заголовка (до следующего ## или не-табличной строки)
let last=-1;
for(let i=head+1;i<lines.length;i++){
  if(/^#{2,3}\s/.test(lines[i]))break;
  if(/^\s*\|.*\|/.test(lines[i]))last=i;
  else if(last>=0&&lines[i].trim())break;
}
if(last<0){console.error(`Таблица в разделе «${section}» не найдена`);process.exit(2)}
lines.splice(last+1,0,`| ${tid} | ${gist} | — | ${links==='—'?'—':links} |`);
writeFileSync(PLAN,lines.join('\n'));
console.log(`✅ ${tid} → план, раздел «${section}» (после строки ${last+1}) — заполните критерий`);
