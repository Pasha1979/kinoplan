#!/usr/bin/env node
/**
 * brain:set / brain:link — атомарные правки реестров _extracted/ (T-261).
 * Построчно, с экранированием | и lint-валидацией после записи —
 * замена одноразовым regex-скриптам, которые ломали таблицы (L-73).
 *
 *   node scripts/brain/set.mjs <ID> "<новый статус>"           — статус записи (кол. 7)
 *   node scripts/brain/set.mjs <ID> "<статус>" --col <n>       — произвольная колонка
 *   node scripts/brain/set.mjs <ID1> --link <ID2>              — связь →ID2 в кол. связей
 *
 * Коды выхода: 0 ok · 1 ошибка использования · 2 запись не найдена · 3 lint упал (файл откачен)
 */
import {readFileSync,writeFileSync} from 'fs';
import {join} from 'path';
import {execFileSync} from 'child_process';

const ROOT=process.env.BRAIN_EXTRACTED||join(import.meta.dirname,'..','..','_ai_workspace','_extracted');
const FILES={I:'ideas.md',T:'tasks.md',R:'rules.md',L:'lessons.md',Q:'questions.md',D:'decisions.md'};
const STATUS_COL=7,LINK_COL=9;
const esc=s=>s.replace(/\|/g,'\\|').replace(/\s+/g,' ').trim();

const [id,...rest]=process.argv.slice(2);
const linkIdx=rest.indexOf('--link'),colIdx=rest.indexOf('--col');
const usage=()=>{
  console.error('Использование: brain:set <ID> "<статус>" [--col n] | brain:set <ID> --link <ID2>');
  process.exit(1);
};
if(!id||!rest.length)usage();
const prefix=id.match(/^([A-Z])-/)?.[1];
const file=prefix&&FILES[prefix];
if(!file){console.error(`Неизвестный префикс ID: ${id}`);process.exit(1)}

const path=join(ROOT,file);
const orig=readFileSync(path,'utf8');
const lines=orig.split('\n');
const i=lines.findIndex(l=>new RegExp(`^\\|\\s*${id}\\s*\\|`).test(l));
if(i<0){console.error(`Запись ${id} не найдена в ${file}`);process.exit(2)}

const cells=lines[i].split(/(?<!\\)\|/);
const set=(n,v)=>{while(cells.length<=n)cells.push(' ');cells[n]=' '+v+' '};

if(linkIdx>=0){
  const target=rest[linkIdx+1];
  if(!target)usage();
  const cur=(cells[LINK_COL]||'').trim();
  if(new RegExp(`\\b${target}\\b`).test(cur)){console.log(`= связь ${id} → ${target} уже есть`);process.exit(0)}
  set(LINK_COL,cur==='—'||!cur?`→${target}`:`${cur}; →${target}`);
}else{
  const status=rest[0];
  if(!status)usage();
  const col=colIdx>=0?+rest[colIdx+1]:STATUS_COL;
  if(!(col>0))usage();
  set(col,esc(status));
}
lines[i]=cells.join('|');
writeFileSync(path,lines.join('\n'));

// lint-валидация: если реестры сломались — откат и ненулевой код
try{execFileSync('node',['scripts/brain/check-registries.mjs'],{stdio:'pipe'})}
catch{writeFileSync(path,orig);console.error('❌ lint упал после записи — файл откачен');process.exit(3)}
console.log(`✅ ${id} обновлён: ${(cells[STATUS_COL]||'').trim().slice(0,60)}`);
