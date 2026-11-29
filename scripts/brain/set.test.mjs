// T-261: тесты brain:set — атомарные правки реестров (защита от класса L-73)
import {describe,it,expect,beforeAll,afterAll} from 'vitest';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'fs';
import {join} from 'path';
import {execFileSync} from 'child_process';

let dir;
const tasks=()=>readFileSync(join(dir,'tasks.md'),'utf8');
const run=(args)=>execFileSync('node',['scripts/brain/set.mjs',...args],
  {encoding:'utf8',env:{...process.env,BRAIN_EXTRACTED:dir}});

beforeAll(()=>{
  dir=mkdtempSync('brain-set-');
  writeFileSync(join(dir,'tasks.md'),
    '# tasks\n| T-1 | «текст» | суть | источник | 01.01.2026 | модуль | 📅 | P1 | — |\n');
});
afterAll(()=>rmSync(dir,{recursive:true,force:true}));

describe('brain:set',()=>{
  it('меняет статус атомарно',()=>{
    run(['T-1','✅ 29.11.2026: готово']);
    expect(tasks()).toContain('| ✅ 29.11.2026: готово | P1 | — |');
  });
  it('экранирует | в статусе — колонки не съезжают',()=>{
    run(['T-1','✅ формат a|b']);
    const row=tasks().split('\n').find(l=>l.includes('T-1'));
    expect(row).toContain('a\\|b');
    expect(row.split(/(?<!\\)\|/)).toHaveLength(11);
  });
  it('--link добавляет связь и дедупит',()=>{
    run(['T-1','--link','I-9']);
    run(['T-1','--link','I-9']);
    expect(tasks().match(/→I-9/g)).toHaveLength(1);
  });
});
