const parts = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "numeric", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const read = (value: Date) => Object.fromEntries(parts.formatToParts(value).map(part => [part.type, part.value]));

/** COPY의 시각: 오늘이면 `today`만, 아니면 "12월 23일(수) 16:00". 화면을 켜 둔 채 날이 바뀌어도 어제의 시각을 오늘로 읽지 않게 지금 날짜와 견준다. */
function label(value: string, today: (time: string) => string, now: Date) {
  const at = read(new Date(value)), current = read(now);
  const time = `${at.hour}:${at.minute}`;
  return at.year === current.year && at.month === current.month && at.day === current.day ? today(time) : `${at.month}월 ${at.day}일(${at.weekday}) ${time}`;
}
/** "오늘 16:00" */
export const dayTime = (value: string, now = new Date()) => label(value, time => `오늘 ${time}`, now);
/** "16:00". 뒤에 "에"가 붙는 문장에 쓴다. */
export const plainTime = (value: string, now = new Date()) => label(value, time => time, now);
/**
 * 그 날짜의 낮. 발주의 묶음은 요약의 기준 날짜로 나뉘므로, 묶음 안의 시각도 지금이 아니라 그 날짜와 견주어 적는다.
 * 켜 둔 채 자정을 넘기고 새로 읽기 전이어도 "내일 이후"에 "오늘 09:00"이 서지 않는다.
 */
export const dayOf = (date: string) => new Date(`${date}T12:00:00+09:00`);
/** "12월 25일(금)". 날짜만 말하는 문장에 쓰고, 오늘이어도 날짜로 적는다. */
export const dayName = (value: string) => { const at = read(new Date(value)); return `${at.month}월 ${at.day}일(${at.weekday})`; };
/** 한국 날짜 "2026-12-23". 요약의 기준 날짜와 견준다. */
export const kstDate = (value: string) => { const at = read(new Date(value)); return `${at.year}-${at.month!.padStart(2, "0")}-${at.day!.padStart(2, "0")}`; };
