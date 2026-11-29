// T-195 (I-183): тесты analyzeCoverage — критерий «тест ловит намеренно протухшую задачу»
import {describe,it,expect} from 'vitest';
import {analyzeCoverage,periodicDue,reverseCoverage,planOrphans,deadlineDue,seychasEmpty,warningKey,todoOrphans} from './check-coverage.mjs';

const NOW=Date.parse('2026-11-16');
const idea=(id,status,prio,links='—')=>`| ${id} | текст | суть | источник | 16.11.2026 | модуль | ${status} | ${prio} | ${links} |`;
const task=(id,status,date,links='—',text='описание')=>`| ${id} | ${text} | раздел | источник | ${date} | модуль | ${status} | P1 | ${links} |`;

describe('brain:coverage',()=>{
  it('ловит принятую P1-идею без задачи',()=>{
    const w=analyzeCoverage([idea('I-900','📅','P1')].join('\n'),'');
    expect(w.some(x=>x.includes('I-900')&&x.includes('без задачи'))).toBe(true);
  });
  it('не ругается на идею, закрытую задачей (связь в задаче)',()=>{
    const w=analyzeCoverage([idea('I-901','📅','P1')].join('\n'),task('T-900','📅','16.11.2026','I-901'));
    expect(w.some(x=>x.includes('I-901'))).toBe(false);
  });
  it('не ругается на идею с T-ссылкой в своей колонке связей',()=>{
    const w=analyzeCoverage([idea('I-902','📅','P2','T-901')].join('\n'),'');
    expect(w.some(x=>x.includes('I-902'))).toBe(false);
  });
  it('ловит ✅-задачу без доказательства',()=>{
    const w=analyzeCoverage('',task('T-901','✅','16.11.2026','—','купить молоко'));
    expect(w.some(x=>x.includes('T-901')&&x.includes('без доказательства'))).toBe(true);
  });
  it('пропускает ✅-задачу с доказательством (коммит)',()=>{
    const w=analyzeCoverage('',task('T-902','✅','16.11.2026','—','коммит abc1234, тесты зелёные'));
    expect(w.some(x=>x.includes('T-902'))).toBe(false);
  });
  it('ловит протухшую 🔄-задачу (в работе > 14 дней)',()=>{
    const w=analyzeCoverage('',task('T-903','🔄','01.10.2026'),{now:NOW,staleDays:14});
    expect(w.some(x=>x.includes('T-903')&&x.includes('протухла'))).toBe(true);
  });
  it('пропускает свежую 🔄-задачу',()=>{
    const w=analyzeCoverage('',task('T-904','🔄','15.11.2026'),{now:NOW,staleDays:14});
    expect(w.some(x=>x.includes('T-904'))).toBe(false);
  });
  // T-246: e2e-критерий без spec-файла
  const planRow=(id,crit)=>`| ${id} | название | ${crit} | — |`;
  const planNowRow=(id,crit)=>`| 3 | ${id} имя | модуль | ${crit} | — |`;
  it('ловит ✅ с e2e-критерием в плане, но без T-ID в спеках',()=>{
    const w=analyzeCoverage('',task('T-910','✅','16.11.2026','—','e2e сделано'),
      {planMd:planRow('T-910','e2e свернуть/развернуть'),specTexts:'// spec без T-ID'});
    expect(w.some(x=>x.includes('T-910')&&x.includes('e2e-критерием'))).toBe(true);
  });
  it('пропускает ✅ с e2e-критерием, когда T-ID есть в спеке',()=>{
    const w=analyzeCoverage('',task('T-911','✅','16.11.2026','—','e2e сделано'),
      {planMd:planRow('T-911','e2e навигация'),specTexts:'// T-911: outline spec'});
    expect(w.some(x=>x.includes('T-911')&&x.includes('e2e-критерием'))).toBe(false);
  });
  it('не ругается на 📅-задачу с e2e-критерием — она ещё не закрыта',()=>{
    const w=analyzeCoverage('',task('T-912','📅','16.11.2026'),
      {planMd:planRow('T-912','e2e навигация'),specTexts:''});
    expect(w.some(x=>x.includes('T-912')&&x.includes('e2e-критерием'))).toBe(false);
  });
  it('нарративное упоминание «e2e T-…» в тексте плана — не критерий',()=>{
    const narrative='**Фаза 2** ✅: **T-913** renumber в той же tr (e2e T-91)';
    const w=analyzeCoverage('',task('T-913','✅','16.11.2026','—','коммит abc1234'),
      {planMd:narrative,specTexts:'// spec без T-ID'});
    expect(w.some(x=>x.includes('T-913')&&x.includes('e2e-критерием'))).toBe(false);
  });
  it('e2e-критерий в таблице СЕЙЧАС (№ | T-… | модуль | критерий)',()=>{
    const w=analyzeCoverage('',task('T-914','✅','16.11.2026','—','e2e сделано'),
      {planMd:planNowRow('T-914','e2e навигация'),specTexts:''});
    expect(w.some(x=>x.includes('T-914')&&x.includes('e2e-критерием'))).toBe(true);
  });
  it('мета-упоминание «e2e-критерий»/«содержит e2e» в тексте критерия — не флаг',()=>{
    const row='| T-915 | мета | e2e-критерий задачи → warning | s | 16.11.2026 | мозг | ✅ 16.11 | P1 | — |';
    const w=analyzeCoverage('',row,{planMd:'',specTexts:'x'});
    expect(w.some(x=>x.includes('T-915')&&x.includes('e2e-критерием'))).toBe(false);
  });
  it('чистые реестры → ноль предупреждений',()=>{
    const w=analyzeCoverage(
      [idea('I-905','📅','P1','T-905'),idea('I-906','💭','P3')].join('\n'),
      task('T-905','✅','16.11.2026','I-905','коммит def5678'),
      {now:NOW});
    expect(w).toHaveLength(0);
  });
});

describe('T-239: periodic-задачи 🔁',()=>{
  it('флагает просроченную 🔁 до DD.MM.YYYY',()=>{
    const w=periodicDue(task('T-910','🔁 до 01.11.2026','16.10.2026'),{now:NOW});
    expect(w.some(x=>x.includes('T-910')&&x.includes('просрочена'))).toBe(true);
  });
  it('не флагает 🔁 со сроком в будущем',()=>{
    const w=periodicDue(task('T-911','🔁 до 01.01.2027','16.11.2026'),{now:NOW});
    expect(w).toHaveLength(0);
  });
  it('просроченная 🔁 даёт ключ baseline overdue',()=>{
    const w=periodicDue(task('T-912','🔁 до 01.11.2026','16.10.2026'),{now:NOW});
    expect(warningKey(w[0])).toBe('T-912:overdue');
  });
});

describe('T-233: reverse-coverage',()=>{
  it('флагает src-файл без упоминания в доках',()=>{
    const w=reverseCoverage(['components/NewWidget','store/useAuth'],'упоминание useAuth есть');
    expect(w).toHaveLength(1);
    expect(w[0]).toContain('components/NewWidget');
  });
  it('reverse-варнинг получает ключ baseline по имени файла',()=>{
    const w=reverseCoverage(['components/NewWidget'],'');
    expect(warningKey(w[0])).toBe('components/NewWidget:reverse');
  });
});

describe('T-262: план-радар',()=>{
  const plan='| T-920 | в плане | да | — |';
  it('флагает 📅 P1-задачу вне плана',()=>{
    const w=planOrphans(plan,task('T-921','📅','20.11.2026'));
    expect(w.some(x=>x.includes('T-921')&&x.includes('не в плане'))).toBe(true);
  });
  it('не флагает задачу, которая в плане',()=>{
    const w=planOrphans(plan,task('T-920','📅','20.11.2026'));
    expect(w).toHaveLength(0);
  });
  it('P3-бэклог не флагается — осознанный бэклог',()=>{
    const t=task('T-922','📅','20.11.2026').replace('| P1 |','| P3 |');
    expect(planOrphans(plan,t)).toHaveLength(0);
  });
  it('ключ baseline not-in-plan',()=>{
    const w=planOrphans(plan,task('T-923','📅','20.11.2026'));
    expect(warningKey(w[0])).toBe('T-923:not-in-plan');
  });
});

describe('T-238: дедлайны (колонка 10)',()=>{
  const dl=(id,deadline,status='📅')=>`| ${id} | текст | суть | источник | 01.11.2026 | модуль | ${status} | P1 | — | ⏰ ${deadline} |`;
  it('флагает просроченный дедлайн у открытой задачи',()=>{
    const w=deadlineDue(dl('T-930','01.11.2026'),{now:NOW});
    expect(w.some(x=>x.includes('T-930')&&x.includes('дедлайн просрочен'))).toBe(true);
  });
  it('не флагает ✅-задачу с просроченным дедлайном — она закрыта',()=>{
    const w=deadlineDue(dl('T-931','01.11.2026','✅ 10.11.2026'),{now:NOW});
    expect(w).toHaveLength(0);
  });
  it('не флагает дедлайн в будущем',()=>{
    const w=deadlineDue(dl('T-932','01.01.2027'),{now:NOW});
    expect(w).toHaveLength(0);
  });
});

describe('T-266: СЕЙЧАС без фокуса',()=>{
  it('флагает секцию, где все строки ✅ (разделитель таблицы не мешает)',()=>{
    const p='## 🔴 СЕЙЧАС\n| # | Задача |\n|---|---|\n| 1 | ✅ волна 1 |\n| 2 | ✅ волна 2 |\n\n## ДАЛЬШЕ';
    expect(seychasEmpty(p).length).toBe(1);
  });
  it('не флагает секцию с открытой работой',()=>{
    const p='## 🔴 СЕЙЧАС\n| # | Задача |\n| 1 | ✅ волна 1 |\n| 2 | работа впереди |\n\n## ДАЛЬШЕ';
    expect(seychasEmpty(p)).toHaveLength(0);
  });
});

describe('T-269: TODO-радар',()=>{
  it('флагает TODO без привязки к задаче',()=>{
    const w=todoOrphans([{file:'src/components/Foo.tsx',hits:['// TODO: переписать рендер']}]);
    expect(w).toHaveLength(1);
    expect(w[0]).toContain('Foo.tsx');
  });
  it('не флагает TODO с T-ID на той же строке',()=>{
    const w=todoOrphans([{file:'src/components/Foo.tsx',hits:['// TODO T-123: переписать рендер']}]);
    expect(w).toHaveLength(0);
  });
  it('считает только непривязанные: 1 из 2',()=>{
    const w=todoOrphans([{file:'src/a.ts',hits:['// FIXME T-9: баг','// TODO: рефактор']}]);
    expect(w[0]).toContain('1 TODO');
  });
});
