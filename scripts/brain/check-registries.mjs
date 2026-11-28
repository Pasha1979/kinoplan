#!/usr/bin/env node
import {readFileSync,existsSync} from 'fs';
const REGS=['ideas','rules','tasks','decisions','questions','lessons'];
// T-250: канонические статусы задач — первая позиция ячейки статуса
const TASK_STATUS=/^[✅📅🔄⏸️❌👤💭❓🔁]/u;
const cell=(l,i)=>l.split(/(?<!\\)\|/).map(s=>s.trim())[i]||'';
let bad=[],total=0,withSrc=0,badStatus=[];
for(const r of REGS){
 for(const line of readFileSync(`_ai_workspace/_extracted/${r}.md`,'utf8').split('\n')){
  if(!/^\| [A-Z]-\d+ /.test(line))continue;total++;
  const src=cell(line,4);
  if(src)withSrc++;
  for(const file of src.match(/[^\s,+()»«]+\.md/g)||[]){
   const c=[file,`_ai_workspace/${file}`,`_ai_workspace/_archive/v3/${file}`,`_ai_workspace/_archive/${file}`,`./${file}`];
   if(!c.some(p=>existsSync(p)))bad.push(`${r}:${cell(line,1)} → не найден: ${file}`)}
  if(r==='tasks'&&!TASK_STATUS.test(cell(line,7)))
   badStatus.push(`${cell(line,1)} → статус «${cell(line,7).slice(0,40)}» вне канона (✅📅🔄⏸️❌👤💭❓🔁)`);
 }}
console.log(`записей: ${total}, с источником: ${withSrc}`);
if(badStatus.length){console.log(`⚠️ нестандартные статусы задач (${badStatus.length}):`);badStatus.slice(0,20).forEach(b=>console.log('  '+b));process.exit(1)}
if(bad.length){console.log(`⚠️ нерезолвящиеся источники (${bad.length}):`);bad.slice(0,20).forEach(b=>console.log('  '+b));process.exit(1)}
console.log('✅ check-registries: все записи имеют источник, статусы задач в каноне');
