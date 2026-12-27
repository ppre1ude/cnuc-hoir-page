// "2026-03-02"를 "3. 2."로, 해까지 보일 때는 "2026. 3. 2."로 씁니다. 날짜만 있는 값이라 시간대 계산 없이 글자로 나눕니다.
// 시각을 한국 날짜로 바꾸는 일은 features/event/events.ts의 seoulDateKey가 합니다.
export function shortDate(value: string, withYear = false): string {
  const [year, month, day] = value.split("-").map(Number);
  return `${withYear ? `${year}. ` : ""}${month}. ${day}.`;
}
