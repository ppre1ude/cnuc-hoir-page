import { Select } from "../../components/ui";
import { monthLabel, type Period } from "./attendanceSummary";
import styles from "./AttendanceSummary.module.css";

// 시작 달과 끝 달을 고릅니다. 앞뒤가 뒤집히게 고르면 다른 쪽이 따라옵니다.
export function PeriodSelect({ value, months, onChange }: { value: Period; months: string[]; onChange: (period: Period) => void }) {
  return <div className={styles.period} role="group" aria-label="기간">
    <span className={styles.periodLabel}>기간</span>
    <Select aria-label="시작 달" value={value.from}
      onChange={(event) => onChange({ from: event.target.value, to: event.target.value > value.to ? event.target.value : value.to })}>
      {months.map((month) => <option key={month} value={month}>{monthLabel(month)}</option>)}
    </Select>
    <span aria-hidden="true">~</span>
    <Select aria-label="끝 달" value={value.to}
      onChange={(event) => onChange({ from: event.target.value < value.from ? event.target.value : value.from, to: event.target.value })}>
      {months.map((month) => <option key={month} value={month}>{monthLabel(month)}</option>)}
    </Select>
  </div>;
}
