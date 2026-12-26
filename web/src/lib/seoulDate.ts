// 날짜만 다루는 화면(회비 사용 내역, 비품 대여)이 함께 쓰는 한국 시간 날짜 도우미입니다.

// "2026-03-02"를 "3. 2."로, 해까지 보일 때는 "2026. 3. 2."로 씁니다. 날짜만 있는 값이라 시간대 계산 없이 글자로 나눕니다.
export function shortDate(value: string, withYear = false): string {
  const [year, month, day] = value.split("-").map(Number);
  return `${withYear ? `${year}. ` : ""}${month}. ${day}.`;
}

// 그 순간이 한국 시간으로 며칠인지("YYYY-MM-DD")입니다. 시각을 주지 않으면 오늘입니다.
export function seoulDay(at: Date | string = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(at));
}
