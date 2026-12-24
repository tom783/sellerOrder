import { performance } from 'node:perf_hooks';
import { nextDispatch } from '../src/dispatch-calendar.ts';
import type { Calendar, ClosedDay } from '../src/dispatch-calendar.ts';

const closed: ClosedDay[] = Array.from({length:50}, (_, i) => ({kind:'range',from:`2027-${String(2 + Math.floor(i / 28)).padStart(2,'0')}-${String(i % 28 + 1).padStart(2,'0')}`,to:`2027-${String(2 + Math.floor(i / 28)).padStart(2,'0')}-${String(i % 28 + 1).padStart(2,'0')}`}));
const base: Calendar = {supplier:{kind:'set',slots:[1,2,3,4,5].flatMap(weekday => [600,960].map(minute => ({weekday,minute})))},product:{kind:'custom',slots:[{weekday:6,minute:720}]},closed};
const now = new Date('2026-12-26T04:00:00Z');
function measure(name: string, calendar: Calendar, ordered: Date, count: number): void {
  const start = performance.now();
  const results: Record<string, number> = {};
  for (let i = 0; i < count; i++) {
    const kind = nextDispatch(calendar,ordered,now).kind;
    results[kind] = (results[kind] ?? 0) + 1;
  }
  console.log(JSON.stringify({name,count,closedRules:calendar.closed.length,results,elapsedMs:Math.round((performance.now()-start)*100)/100}));
}
measure('보통',base,now,5000);
measure('1년 안에 발주 없음',{...base,closed:[...closed.map(() => ({kind:'range' as const,from:'2030-01-01',to:'2030-01-01'})).slice(1),{kind:'range',from:'2026-12-26',to:'2028-01-01'}]},now,100);
measure('1년 전 주문',base,new Date('2025-12-26T04:00:00Z'),5000);
