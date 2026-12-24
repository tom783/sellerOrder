import { performance } from 'node:perf_hooks';
import { nextDispatch } from '../src/dispatch-calendar.ts';
import type { Calendar, ClosedDay } from '../src/dispatch-calendar.ts';

const closed: ClosedDay[] = Array.from({length:50}, (_, i) => ({kind:'range',from:`2027-${String(2 + Math.floor(i / 28)).padStart(2,'0')}-${String(i % 28 + 1).padStart(2,'0')}`,to:`2027-${String(2 + Math.floor(i / 28)).padStart(2,'0')}-${String(i % 28 + 1).padStart(2,'0')}`}));
const calendar: Calendar = {supplier:{kind:'set',slots:[1,2,3,4,5].flatMap(weekday => [600,960].map(minute => ({weekday,minute})))},product:{kind:'custom',slots:[{weekday:6,minute:720}]},closed};
const now = new Date('2026-12-26T04:00:00Z');
const start = performance.now();
let calculated = 0;
for (let i = 0; i < 5000; i++) if (nextDispatch(calendar,now,now).kind === 'at') calculated++;
console.log(JSON.stringify({products:5000,closedRules:closed.length,calculated,elapsedMs:Math.round((performance.now()-start)*100)/100}));
