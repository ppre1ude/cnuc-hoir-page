import { apiRequest } from "../../lib/api";

export type CalendarFeed = { token: string | null };

export function getCalendarFeed(): Promise<CalendarFeed> { return apiRequest("/calendar-feed"); }
// 처음이면 만들고, 이미 있으면 바꿉니다. 바꾸면 옛 주소는 바로 끊깁니다.
export function issueCalendarFeed(): Promise<{ token: string }> { return apiRequest("/calendar-feed", { method: "POST" }); }

// 캘린더 앱이 읽는 주소입니다. 사이트와 같은 출처의 /api/v1을 거쳐 서버로 갑니다.
export function calendarAddress(origin: string, token: string): string {
  return `${origin}/api/v1/public/calendar/${token}.ics`;
}

// 아이폰과 맥은 webcal 주소를 누르면 캘린더 구독을 묻습니다.
export function webcalAddress(address: string): string {
  return address.replace(/^https?:/, "webcal:");
}
