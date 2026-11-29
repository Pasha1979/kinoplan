#!/usr/bin/env node
// check-boot: бюджет размера boot-набора — единый источник списка и бюджета: _ai_workspace/brain.config.json → "boot"
// приоритет бюджета: BOOT_BUDGET env > config.boot.budget > 8000 (≈ 2 страницы)
import {readFileSync,existsSync} from 'fs';
const V4='_ai_workspace/v4';
const cfg=(()=>{try{return JSON.parse(readFileSync('_ai_workspace/brain.config.json','utf8')).boot||{}}catch{return{}}})();
const BUDGET=+(process.env.BOOT_BUDGET||cfg.budget||8000);
const FILES=cfg.files||['SESSION_HANDOFF.md','CONTEXT_CHECKPOINT.md','00_ВИДЕНИЕ.md','TARGET_STATE.md','02_СТАТУС.md','04_ПРАВИЛА.md','01_ПЛАН.md#СЕЙЧАС'];
const parts=[],missing=[];
for(const spec of FILES){
 const [f,sec]=spec.split('#');
 if(!existsSync(`${V4}/${f}`)){parts.push([f,0]);missing.push(f);continue}
 const t=readFileSync(`${V4}/${f}`,'utf8');
 if(!sec)parts.push([f,t.length]);
 else if(sec==='СЕЙЧАС'){const m=t.match(/## 🔴 СЕЙЧАС[\s\S]*?(?=\n## (?!🔴)|$)/);parts.push([`${f} «СЕЙЧАС»`,(m?m[0]:'').length]);if(!m)missing.push(`${f}#${sec}`)}
 else{const re=new RegExp(`## [^\n]*${sec}[^\n]*[\\s\\S]*?(?=\\n## |$)`);const m=t.match(re);parts.push([`${f} «${sec}»`,(m?m[0]:'').length]);if(!m)missing.push(`${f}#${sec}`)}
}
for(const s of missing)console.log(`   ⚠️ check-boot: секция не найдена — ${s}`);
const total=parts.reduce((s,[,n])=>s+n,0);
const max=Math.max(...parts.map(([,n])=>n));
for(const [f,n] of parts){
 const share=Math.round(n/BUDGET*100);
 const mark=n===max?' ← самый большой':'';
 console.log(`  ${String(n).padStart(6)} ${String(share).padStart(3)}%  ${f}${mark}`);
}
// T-20: наглядный прогресс бюджета — шкала 20 делений
const pct=Math.round(total/BUDGET*100);
const filled=Math.min(20,Math.round(pct/5));
const bar='█'.repeat(filled)+'░'.repeat(20-filled);
console.log(`boot-набор: ${total} символов · бюджет: ${BUDGET}`);
console.log(`  [${bar}] ${pct}%`);
if(total>BUDGET){console.log(`❌ check-boot: превышение на ${total-BUDGET} символов — boot раздут (правило: ≤2 страницы)`);process.exit(1)}
console.log(`✅ check-boot: в пределах бюджета (запас ${BUDGET-total})`);
