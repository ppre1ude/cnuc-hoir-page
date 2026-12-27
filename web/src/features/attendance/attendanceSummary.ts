import { apiRequest } from "../../lib/api";
import type { Part } from "../auth/session";
import { addMonths, monthBounds, seoulDateKey } from "../event/events";

// 정기연습과 비정기연습에서 센 횟수입니다. 서버의 AttendanceSummaryService가 한 곳에서 셉니다.
export type AttendanceCounts = { checkedIn: number; late: number; missed: number };
export type MemberAttendanceSummary = AttendanceCounts & {
  memberId: number; name: string; part: Part | null; cohort: number | null; memberType: "ACTIVE" | "OB" | null;
};
// 달은 "YYYY-MM"이고 한국 시간 기준입니다.
export type Period = { from: string; to: string };
export type SummarySort = "name" | "missed" | "late" | "rate";

// 합창단을 창단한 달입니다. 이보다 앞선 달은 고를 수 없습니다.
const FIRST_MONTH = "2024-12";

// 지각은 온 것으로 칩니다. 한 번이라도 빠졌으면 100이 되지 않게 내림합니다. 센 연습이 없으면 null입니다.
// 100을 먼저 곱합니다. 먼저 나누면 29/50 같은 값이 57.99999999999999가 되어 58이 57로 내려갑니다.
export function attendanceRate({ checkedIn, late, missed }: AttendanceCounts): number | null {
  const total = checkedIn + late + missed;
  return total === 0 ? null : Math.floor(((checkedIn + late) * 100) / total);
}

// 처음 채워 두는 기간입니다. 3월~8월, 9월~다음 해 2월로 나눕니다.
export function currentTerm(now: Date): Period {
  const [year, month] = seoulDateKey(now).split("-").map(Number);
  if (month >= 3 && month <= 8) return { from: `${year}-03`, to: `${year}-08` };
  const start = month >= 9 ? year : year - 1;
  return { from: `${start}-09`, to: `${start + 1}-02` };
}

export function monthOptions(now: Date): string[] {
  const last = currentTerm(now).to;
  const months: string[] = [];
  for (let month = FIRST_MONTH; month <= last; month = addMonths(month, 1)) months.push(month);
  return months;
}

export function monthLabel(month: string): string {
  const [year, number] = month.split("-").map(Number);
  return `${year}년 ${number}월`;
}

// 서버는 2년(732일)을 넘는 기간을 거절합니다(AttendanceSummaryService.MAX_PERIOD). 24개월은 가장 길어도 731일입니다.
const MAX_MONTHS = 24;

// 한쪽 달을 바꾸면 다른 쪽을 맞춥니다. 앞뒤가 뒤집히면 같은 달로, 24개월을 넘으면 그 안으로 당깁니다.
export function periodFrom(period: Period, from: string): Period {
  const latest = addMonths(from, MAX_MONTHS - 1);
  return { from, to: period.to < from ? from : period.to > latest ? latest : period.to };
}
export function periodTo(period: Period, to: string): Period {
  const earliest = addMonths(to, 1 - MAX_MONTHS);
  return { from: period.from > to ? to : period.from < earliest ? earliest : period.from, to };
}

// 서버에는 시작 달의 첫날 0시부터 끝 달의 다음 달 첫날 0시 전까지를 보냅니다.
export function periodBounds(period: Period): { from: string; to: string } {
  return { from: monthBounds(period.from).from, to: monthBounds(period.to).to };
}

// 받은 순서가 이름순이라, 기준이 같으면 이름순이 그대로 남습니다. 출석률이 없는 단원은 맨 뒤입니다.
export function sortSummaries(rows: MemberAttendanceSummary[], sort: SummarySort): MemberAttendanceSummary[] {
  if (sort === "name") return rows;
  if (sort === "rate") return [...rows].sort((first, second) => (attendanceRate(first) ?? 101) - (attendanceRate(second) ?? 101));
  return [...rows].sort((first, second) => second[sort] - first[sort]);
}

export function getMyAttendanceSummary(period: Period): Promise<AttendanceCounts> {
  const { from, to } = periodBounds(period);
  return apiRequest(`/attendance/me/summary?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
}
export function getAdminAttendanceSummary(period: Period): Promise<MemberAttendanceSummary[]> {
  const { from, to } = periodBounds(period);
  return apiRequest(`/admin/attendance/summary?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
}
