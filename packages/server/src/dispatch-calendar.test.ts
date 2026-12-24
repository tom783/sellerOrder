import { describe, expect, it } from "vitest";
import { confirmationWaitUntil, dateOnlyDeadline, deadlineUrgentAt, earliestNewGap, hasDispatchOn, isExternalDispatchEnabled, isReady, nextDispatch } from "./dispatch-calendar.ts";
import type { Calendar, ClosedDay, Slot } from "./dispatch-calendar.ts";

const at = (s: string) => new Date(`${s}+09:00`);
const slots = (days: number[], ...minutes: number[]): Slot[] => days.flatMap(weekday => minutes.map(minute => ({ weekday, minute })));
const weekdays = [1, 2, 3, 4, 5], daily = [0, 1, 2, 3, 4, 5, 6];
const range = (from: string, to = from): ClosedDay => ({ kind: "range", from, to });
const calendar = (supplier: Slot[] | null, product: Slot[] | null, closed: ClosedDay[] = []): Calendar => ({ supplier: supplier === null ? { kind: "unset" } : { kind: "set", slots: supplier }, product: product === null ? { kind: "same" } : { kind: "custom", slots: product }, closed });
const wd16 = slots(weekdays, 960), wd1016 = slots(weekdays, 600, 960), all16 = slots(daily, 960), sat12 = slots([6], 720);

type Example = [number, Calendar, string, string | null, string?, string[]?];
const examples: Example[] = [
  [1,calendar(wd16,null,[range('2026-12-25')]),'2026-12-24T17:00:00','2026-12-28T16:00:00'],
  [2,calendar(wd16,null,[range('2026-12-25')]),'2026-12-26T10:00:00','2026-12-28T16:00:00'],
  [3,calendar(wd16,null,[range('2026-12-25','2026-12-28')]),'2026-12-24T17:00:00','2026-12-29T16:00:00'],
  [4,calendar(wd16,slots(weekdays,1020)),'2026-12-28T09:00:00','2026-12-28T16:00:00'],
  [5,calendar(wd16,slots(weekdays,840)),'2026-12-28T09:00:00','2026-12-28T14:00:00'],
  [6,calendar(wd1016,sat12),'2026-12-24T09:00:00','2026-12-28T10:00:00'],
  [7,calendar(wd1016,sat12),'2026-12-28T11:00:00','2026-12-28T16:00:00'],
  [8,calendar(wd16,slots([5],720),[range('2026-12-25')]),'2026-12-24T17:00:00','2026-12-28T16:00:00'],
  [9,calendar(null,slots(daily,720),[range('2026-12-25')]),'2026-12-24T13:00:00','2026-12-26T12:00:00'],
  [10,calendar(null,null),'2026-12-24T13:00:00',null],
  [11,calendar([],slots(daily,720)),'2026-12-24T13:00:00',null],
  [12,calendar(wd16,[]),'2026-12-24T13:00:00',null],
  [13,calendar(wd1016,null),'2026-12-24T10:00:00','2026-12-24T16:00:00'],
  [14,calendar(all16,null,[{kind:'monthly-day',day:31}]),'2027-04-29T17:00:00','2027-04-30T16:00:00'],
  [15,calendar(all16,null,[{kind:'monthly-day',day:31}]),'2027-03-30T17:00:00','2027-04-01T16:00:00'],
  [16,calendar(all16,null,[{kind:'monthly-day',day:'last'}]),'2027-02-27T17:00:00','2027-03-01T16:00:00'],
  [17,calendar(all16,null,[{kind:'monthly-day',day:'last'}]),'2028-02-28T17:00:00','2028-03-01T16:00:00'],
  [18,calendar(all16,null,[{kind:'monthly-weekday',weekday:1,ordinal:2}]),'2027-01-10T17:00:00','2027-01-12T16:00:00'],
  [19,calendar(all16,null,[{kind:'monthly-weekday',weekday:5,ordinal:'last'}]),'2027-01-28T17:00:00','2027-01-30T16:00:00'],
  [20,calendar(all16,null,[{kind:'monthly-weekday',weekday:5,ordinal:4}]),'2027-01-21T17:00:00','2027-01-23T16:00:00'],
  [21,calendar(all16,null,[range('2026-12-24','2028-01-01')]),'2026-12-24T13:00:00',null],
  [22,calendar(all16,null,[range('2026-12-24','2026-12-31')]),'2026-12-24T13:00:00','2027-01-01T16:00:00'],
  [23,calendar(wd1016,slots(weekdays,840),[range('2026-12-25')]),'2026-12-25T09:00:00','2026-12-28T14:00:00'],
  [24,calendar(wd1016,slots(weekdays,660,840),[range('2026-12-25')]),'2026-12-25T09:00:00','2026-12-28T11:00:00'],
  [25,calendar(wd1016,slots(weekdays,1020,1080),[range('2026-12-25')]),'2026-12-25T09:00:00','2026-12-28T16:00:00'],
  [26,calendar(slots(daily,10),null),'2026-12-25T00:05:00','2026-12-25T00:10:00'],
  [27,calendar(wd16,null),'2026-12-24T15:00:00','2026-12-25T16:00:00',undefined,['2026-12-24T16:00:00']],
  [28,calendar(wd1016,null),'2026-12-24T15:00:00','2026-12-25T10:00:00',undefined,['2026-12-24T16:00:00']],
  [29,calendar(wd16,null),'2026-12-24T15:00:00','2026-12-28T16:00:00',undefined,['2026-12-24T16:00:00','2026-12-25T16:00:00']],
  [30,calendar(wd1016,sat12),'2026-12-26T13:00:00','2026-12-28T16:00:00',undefined,['2026-12-28T10:00:00']],
  [31,calendar(wd1016,sat12),'2026-12-26T13:00:00','2026-12-28T10:00:00'],
  [32,calendar(wd1016,sat12),'2026-12-26T13:00:00','2026-12-29T10:00:00',undefined,['2026-12-28T10:00:00','2026-12-28T16:00:00']],
  [33,calendar(wd1016,sat12),'2026-12-28T10:30:00','2026-12-28T16:00:00'],
  [34,calendar(wd1016,sat12),'2026-12-28T16:01:00','2027-01-04T10:00:00'],
  [35,calendar(wd1016,sat12),'2026-12-26T13:00:00','2026-12-29T10:00:00','2026-12-28T17:00:00',['2026-12-28T10:00:00','2026-12-28T16:00:00']],
  [36,calendar(wd1016,sat12),'2026-12-26T13:00:00','2026-12-29T10:00:00','2026-12-28T17:00:00'],
  [37,calendar(wd1016,slots([5],720),[range('2026-12-25')]),'2026-12-24T17:00:00','2026-12-28T10:00:00','2026-12-28T09:00:00'],
  [38,calendar(all16,null,[range('2026-12-01','2027-12-19')]),'2026-12-02T09:00:00','2027-12-20T16:00:00','2026-12-24T10:00:00'],
  [39,calendar(wd1016,slots([5],720),[range('2026-12-25')]),'2026-12-24T17:00:00','2026-12-29T10:00:00','2026-12-28T17:00:00'],
  [40,calendar(wd1016,slots([6],720).concat(slots([1],660,840))),'2026-12-26T13:00:00','2027-01-04T11:00:00',undefined,['2026-12-28T11:00:00','2026-12-28T14:00:00']],
  [41,calendar(wd1016,slots([6],720).concat(slots([1],660,840))),'2026-12-26T13:00:00','2026-12-28T14:00:00',undefined,['2026-12-28T11:00:00']],
  [42,calendar(wd16,null),'2026-10-20T09:00:00','2026-12-28T16:00:00','2026-12-26T10:00:00'],
  [43,calendar(wd1016,slots([3],840),[range('2026-12-25')]),'2026-12-25T09:00:00','2026-12-30T14:00:00'],
  [44,calendar(wd1016,sat12),'2026-12-02T09:00:00','2026-12-28T10:00:00','2026-12-26T10:00:00'],
];

describe('DB.md §27.3과 설계 기록 1절의 44개 계산 사례', () => {
  it.each(examples)('사례 %i', (number, c, ordered, expected, now, used) => {
    const result = nextDispatch(c, at(ordered), at(now ?? ordered), (used ?? []).map(at));
    if (expected) expect(result).toEqual({ kind: 'at', at: at(expected) });
    else expect(result.kind).toBe(number === 21 ? 'none-within-year' : 'no-enabled-slots');
  });
});

describe('추가 경계와 공통 달력', () => {
  it('독립 검수: 화요일 신규 주문과 월요일에 쓴 시각', () => {
    const c = calendar(wd1016, sat12);
    expect(nextDispatch(c, at('2026-12-29T09:00:00'), at('2026-12-29T09:00:00'))).toEqual({kind:'at',at:at('2027-01-04T10:00:00')});
    expect(nextDispatch(c, at('2026-12-28T10:30:00'), at('2026-12-28T10:30:00'), [at('2026-12-28T16:00:00')])).toEqual({kind:'at',at:at('2026-12-29T10:00:00')});
  });
  it('KST 자정 양쪽과 1년 끝 날짜를 포함한다', () => {
    const c = calendar(slots(daily,10),null);
    expect(nextDispatch(c,at('2026-12-24T23:59:00'),at('2026-12-24T23:59:00'))).toEqual({kind:'at',at:at('2026-12-25T00:10:00')});
    expect(nextDispatch(c,at('2026-12-25T00:05:00'),at('2026-12-25T00:05:00'))).toEqual({kind:'at',at:at('2026-12-25T00:10:00')});
    const last = calendar(all16,null,[range('2026-12-24','2027-12-23')]);
    expect(nextDispatch(last,at('2026-12-24T09:00:00'),at('2026-12-24T09:00:00'))).toEqual({kind:'at',at:at('2027-12-24T16:00:00')});
  });
  it.each([
    [null,null,false,false], [null,sat12,true,true], [null,[],false,false],
    [[],null,false,false], [[],sat12,false,true], [[],[],false,false],
    [wd16,null,true,true], [wd16,sat12,true,true], [wd16,[],false,true],
  ])('준비 상태 진리표', (s,p,ready,external) => {
    const c = calendar(s,p,Array.from({length:30},(_,i)=>range(`2027-01-${String(i+1).padStart(2,'0')}`)));
    expect(isReady(c)).toBe(ready);
    expect(isExternalDispatchEnabled(c,false)).toBe(external);
    expect(isExternalDispatchEnabled(c,true)).toBe(false);
  });
  it('공급처와 상품의 발주 유무로 09시 수집 여부를 정한다', () => {
    expect(hasDispatchOn('2026-12-28',[calendar(wd16,[])])).toBe(true);
    expect(hasDispatchOn('2026-12-26',[calendar(wd16,sat12)])).toBe(false);
    expect(hasDispatchOn('2026-12-26',[calendar(null,sat12)])).toBe(true);
    expect(hasDispatchOn('2026-12-25',[calendar(wd16,null,[range('2026-12-25')])])).toBe(false);
    expect(hasDispatchOn('2026-12-28',[])).toBe(false);
  });
  it('확인 기한 입력은 쉬는 날에만 다음 발주 시각을 넣는다', () => {
    const supplier = {kind:'set' as const,slots:slots([1],30)};
    expect(confirmationWaitUntil(supplier,[],[],at('2026-12-27T23:30:00'))).toEqual(at('2026-12-28T00:30:00'));
    expect(confirmationWaitUntil(supplier,[],[],at('2026-12-28T00:30:00'))).toBeNull();
    expect(confirmationWaitUntil({kind:'unset'},[range('2026-12-25')],[{kind:'custom',slots:sat12}],at('2026-12-25T00:30:00'))).toEqual(at('2026-12-26T12:00:00'));
    expect(confirmationWaitUntil({kind:'unset'},[],[{kind:'custom',slots:sat12}],at('2026-12-27T10:00:00'))).toBeNull();
    expect(confirmationWaitUntil({kind:'set',slots:[]},[],[],at('2026-12-27T10:00:00'))).toBeNull();
  });
  it('날짜만 받은 발송 기한은 그날이 끝날 때까지다', () => {
    expect(dateOnlyDeadline('2026-12-31')).toEqual(new Date('2026-12-31T14:59:59.999Z'));
  });
  it.each([
    ['2027-01-01T11:59:00',false,'2026-12-31T15:00:00'],
    ['2027-03-01T11:59:00',false,'2027-02-28T15:00:00'],
    ['2026-12-24T12:00:00',false,'2026-12-24T09:00:00'],
    ['2026-12-24T17:59:00',false,'2026-12-24T09:00:00'],
    ['2026-12-24T18:00:00',false,'2026-12-24T15:00:00'],
    ['2026-12-24T00:00:00',true,'2026-12-24T15:00:00'],
  ])('R315 긴급 시각 %s', (value,dateOnly,expected) => expect(deadlineUrgentAt(at(value),dateOnly)).toEqual(at(expected)));
  it('새로 생기거나 길어진 공백 중 가장 이른 기간만 반환한다', () => {
    const before = calendar(wd16,null), now = at('2026-12-24T09:00:00');
    expect(earliestNewGap(before,before,now)).toBeNull();
    expect(earliestNewGap(before,calendar(wd16,null,[range('2026-12-25'),range('2027-01-01')]),now)).toEqual({from:'2026-12-25',to:'2026-12-27'});
    const old = calendar(wd16,null,[range('2026-12-25')]);
    const changed = calendar(wd16,null,[range('2026-12-24','2026-12-25')]);
    expect(earliestNewGap(old,changed,now)).toEqual({from:'2026-12-24',to:'2026-12-27'});
  });
});

describe('R320 경계와 변형 검출', () => {
  it('입력의 잘못된 시각과 달력 값을 거부한다', () => {
    const good = at('2026-12-24T09:00:00'), invalid = new Date(NaN);
    for (const slot of [{weekday:-1,minute:0},{weekday:7,minute:0},{weekday:0,minute:-1},{weekday:0,minute:1440},{weekday:1.5,minute:0}]) {
      expect(() => nextDispatch(calendar([slot],null),good,good)).toThrow(RangeError);
    }
    expect(() => nextDispatch(calendar(wd16,null),invalid,good)).toThrow(RangeError);
    expect(() => nextDispatch(calendar(wd16,null),good,invalid)).toThrow(RangeError);
    expect(() => nextDispatch(calendar(wd16,null),good,good,[invalid])).toThrow(RangeError);
    expect(() => nextDispatch(calendar(wd16,null,[range('2026-02-30')]),good,good)).toThrow(RangeError);
    expect(() => hasDispatchOn('2026-02-30',[])).toThrow(RangeError);
    expect(() => dateOnlyDeadline('2026-02-30')).toThrow(RangeError);
    expect(() => deadlineUrgentAt(invalid,false)).toThrow(RangeError);
    expect(() => confirmationWaitUntil({kind:'unset'},[],[],invalid)).toThrow(RangeError);
    expect(() => earliestNewGap(calendar(wd16,null),calendar(wd16,null),invalid)).toThrow(RangeError);
    expect(() => isReady(calendar(wd16,null,[{kind:'monthly-weekday',weekday:7,ordinal:1}]))).toThrow(RangeError);
  });
  it('기존 공백과 이틀 공백은 경고하지 않는다', () => {
    const now = at('2026-12-24T09:00:00');
    const existing = calendar(wd16,null,[range('2026-12-25')]);
    expect(earliestNewGap(existing,existing,now)).toBeNull();
    const everyday = calendar(all16,null);
    expect(earliestNewGap(everyday,calendar(all16,null,[range('2026-12-25','2026-12-26')]),now)).toBeNull();
  });
  it('확인 대기: 휴일, 1년 동안 없음, 여러 상품 중 가장 이름', () => {
    const supplier = {kind:'set' as const,slots:wd16}, start = at('2026-12-25T10:00:00');
    expect(confirmationWaitUntil(supplier,[range('2026-12-25')],[],start)).toEqual(at('2026-12-28T16:00:00'));
    expect(confirmationWaitUntil(supplier,[range('2026-12-25','2028-01-01')],[],start)).toBeNull();
    expect(confirmationWaitUntil({kind:'unset'},[range('2026-12-25')],[{kind:'custom',slots:slots([6],720)},{kind:'custom',slots:slots([1],600)}],start)).toEqual(at('2026-12-26T12:00:00'));
  });
  it('공급처 미설정도 사용된 시각과 지금을 건너뛴다', () => {
    const c = calendar(null,slots(daily,600,960));
    const ordered = at('2026-12-24T09:00:00');
    expect(nextDispatch(c,ordered,ordered,[at('2026-12-24T10:00:00')])).toEqual({kind:'at',at:at('2026-12-24T16:00:00')});
    expect(nextDispatch(c,ordered,at('2026-12-24T11:00:00'))).toEqual({kind:'at',at:at('2026-12-24T16:00:00')});
  });
  it('1년 전 주문에도 대체 발주와 보통 상품 요일을 구분한다', () => {
    const ordered = at('2025-12-26T13:00:00'), now = at('2026-12-29T10:00:00');
    expect(nextDispatch(calendar(wd1016,sat12),ordered,now)).toEqual({kind:'at',at:at('2026-12-29T16:00:00')});
    expect(nextDispatch(calendar(wd1016,slots([3],840)),ordered,now)).toEqual({kind:'at',at:at('2026-12-30T14:00:00')});
  });
  it('윤일 1년 뒤는 2월 28일까지이며 정각은 제외한다', () => {
    const c = calendar(all16,null,[range('2028-02-29','2029-02-27')]);
    expect(nextDispatch(c,at('2028-02-29T09:00:00'),at('2028-02-29T09:00:00'))).toEqual({kind:'at',at:at('2029-02-28T16:00:00')});
    const tooLate = calendar(all16,null,[range('2028-02-29','2029-02-28')]);
    expect(nextDispatch(tooLate,at('2028-02-29T09:00:00'),at('2028-02-29T09:00:00'))).toEqual({kind:'none-within-year'});
    expect(nextDispatch(calendar(all16,null),at('2026-12-24T16:00:00'),at('2026-12-24T15:00:00'))).toEqual({kind:'at',at:at('2026-12-25T16:00:00')});
    expect(nextDispatch(calendar(null,all16),at('2026-12-24T16:00:00'),at('2026-12-24T15:00:00'))).toEqual({kind:'at',at:at('2026-12-25T16:00:00')});
  });
  it('매월 마지막 금요일은 넷째 금요일과 다르다', () => {
    const c = calendar(all16,null,[{kind:'monthly-weekday',weekday:5,ordinal:'last'}]);
    expect(nextDispatch(c,at('2027-01-21T17:00:00'),at('2027-01-21T17:00:00'))).toEqual({kind:'at',at:at('2027-01-22T16:00:00')});
  });
});

describe('R328 공백의 실제 끝', () => {
  const now = at('2026-12-24T09:00:00'), before = calendar(all16,null);
  it('오늘부터 1년 경계 밖에서 끝나도 실제 끝을 반환한다', () => {
    expect(earliestNewGap(before,calendar(all16,null,[range('2027-12-23','2028-01-05')]),now)).toEqual({from:'2027-12-23',to:'2028-01-05'});
  });
  it('기존 공백이 1년 경계 밖에서만 늘어난 경우를 감지한다', () => {
    expect(earliestNewGap(calendar(all16,null,[range('2027-12-22','2027-12-25')]),calendar(all16,null,[range('2027-12-22','2027-12-28')]),now)).toEqual({from:'2027-12-22',to:'2027-12-28'});
  });
  it('시작 후 1년 안에 끝나지 않으면 끝은 null이다', () => {
    expect(earliestNewGap(before,calendar(all16,null,[range('2027-12-23','2029-01-01')]),now)).toEqual({from:'2027-12-23',to:null});
  });
  it('오늘부터 1년 동안 발주일이 없으면 공백을 표시하지 않는다', () => {
    expect(earliestNewGap(before,calendar(all16,null,[range('2026-12-24','2028-01-01')]),now)).toBeNull();
  });
});

describe('발주 공백 종료일의 1년 경계', () => {
  const now = at('2027-02-25T09:00:00');
  const before = calendar(wd16,null);
  it('9999년까지 이어지는 기간은 종료일을 알리지 않는다', () => {
    expect(earliestNewGap(before,calendar(wd16,null,[range('2027-03-01','9999-12-31')]),now)).toEqual({from:'2027-02-27',to:null});
  });
  it('시작일부터 정확히 1년째까지 쉬면 그 날짜를 반환한다', () => {
    expect(earliestNewGap(calendar(all16,null),calendar(all16,null,[range('2027-03-01','2028-03-01')]),now)).toEqual({from:'2027-03-01',to:'2028-03-01'});
  });
  it('1년째 다음 날까지 쉬면 끝은 null이다', () => {
    expect(earliestNewGap(calendar(all16,null),calendar(all16,null,[range('2027-03-01','2028-03-02')]),now)).toEqual({from:'2027-03-01',to:null});
  });
  it('전후가 같은 날부터 모두 1년 넘게 비면 알리지 않는다', () => {
    const old = calendar(wd16,null,[range('2027-03-01','2028-03-02')]);
    const changed = calendar(wd16,null,[range('2027-03-01','9999-12-31')]);
    expect(earliestNewGap(old,changed,now)).toBeNull();
  });
});
