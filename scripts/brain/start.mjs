#!/usr/bin/env node
// brain:start (T-263) — сжатый брифинг начала сессии: handoff + СЕЙЧАС + 🧠-блок + варнинги.
// Одна команда вместо ручного чтения boot-набора; файлы остаются источником правды при уточнении.
import {readFileSync,existsSync} from 'fs';
import {execFileSync} from 'child_process';

const V4='_ai_workspace/v4';
const read=p=>existsSync(p)?readFileSync(p,'utf8'):'';
const section=(md,head)=>{
  const lines=md.split('\n'),i=lines.findIndex(l=>l.startsWith(head));
  if(i<0)return '';
  let j=i+1;
  while(j<lines.length&&!/^##\s/.test(lines[j]))j++;
  return lines.slice(i,j).join('\n');
};

console.log('═'.repeat(60));
// 1. handoff — где остановились
const handoff=read(`${V4}/SESSION_HANDOFF.md`);
if(handoff)console.log(handoff.trim(),'\n');
// 2. СЕЙЧАС из плана
const plan=read(`${V4}/01_ПЛАН.md`);
const now=section(plan,'## 🔴 СЕЙЧАС');
if(now)console.log(now.trim(),'\n');
// 3. 🧠 уроки и ограничения + 🎯 «что дальше» из статуса
const status=read(`${V4}/02_СТАТУС.md`);
const brain=section(status,'## 🧠');
if(brain)console.log(brain.trim(),'\n');
const next=section(status,'## 🎯');
if(next)console.log(next.trim(),'\n');
// 4. варнинги гейта — одной сводкой (coverage + lint + guard)
for(const [cmd,label] of [
  ['check-coverage.mjs','coverage'],['brain-lint.mjs','lint'],['check-context-guard.mjs','guard']]){
  try{
    const out=execFileSync('node',[`scripts/brain/${cmd}`],{encoding:'utf8',stdio:['pipe','pipe','pipe']});
    const warn=out.split('\n').filter(l=>l.includes('⚠️'));
    if(warn.length)console.log(`── ${label}:\n${warn.join('\n')}`);
  }catch{/* команда отсутствует/упала — не критично */}
}
console.log('═'.repeat(60));
console.log('💡 подробности: SESSION_HANDOFF · TARGET_STATE · 02_СТАТУС · 04_ПРАВИЛА · 01_ПЛАН');
