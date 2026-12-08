// 定期タスクの時刻の計算（画面に依存しない）
import type { AppData, Frequency, Schedule } from "./types";

const DAY = 24 * 3600 * 1000;
export const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];
/** 時刻を過ぎてもこれ以内なら「遅れて実行」とみなさない（チェックの間隔より長く） */
export const GRACE_MS = 3 * 60 * 1000;

function parseTime(t: string): [number, number] {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t.trim());
  if (!m) return [9, 0];
  return [Math.min(23, Number(m[1])), Math.min(59, Number(m[2]))];
}

function at(base: number, dayOffset: number, time: string): number {
  const [h, mi] = parseTime(time);
  const d = new Date(base);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + dayOffset);
  d.setHours(h, mi, 0, 0);
  return d.getTime();
}

/** after より後の、次に実行する時刻 */
export function nextRunAfter(f: Frequency, after: number): number {
  switch (f.type) {
    case "daily":
      for (let i = 0; i <= 1; i++) {
        const t = at(after, i, f.time);
        if (t > after) return t;
      }
      return at(after, 1, f.time);
    case "weekly": {
      const days = f.days.length ? f.days : [new Date(after).getDay()];
      for (let i = 0; i <= 7; i++) {
        const t = at(after, i, f.time);
        if (t > after && days.includes(new Date(t).getDay())) return t;
      }
      return after + 7 * DAY;
    }
    case "hourly":
      return after + Math.max(1, f.every) * 3600 * 1000;
    case "monthly": {
      // 今月と、その先 13 か月のうち、最初に来る「day 日（なければ月末）」
      const base = new Date(after);
      for (let m = 0; m <= 13; m++) {
        const first = new Date(base.getFullYear(), base.getMonth() + m, 1);
        const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
        const d = new Date(first.getFullYear(), first.getMonth(), Math.min(Math.max(1, f.day), last));
        const [h, mi] = parseTime(f.time);
        d.setHours(h, mi, 0, 0);
        if (d.getTime() > after) return d.getTime();
      }
      return after + 31 * DAY;
    }
  }
}

/** 定期タスクの繰り返し（全部） */
export const frequenciesOf = (s: Pick<Schedule, "frequency" | "extraFrequencies">): Frequency[] => [s.frequency, ...(s.extraFrequencies ?? [])];

/** 繰り返しを入れ直す（1 つ目を frequency に、残りを extraFrequencies に） */
export function withFrequencies<T extends Schedule>(s: T, list: Frequency[]): T {
  const [first, ...rest] = list.length ? list : [s.frequency];
  return { ...s, frequency: first, extraFrequencies: rest.length ? rest : undefined };
}

/** after より後で、いずれかの繰り返しが次に来る時刻 */
export function scheduleNextRun(s: Pick<Schedule, "frequency" | "extraFrequencies">, after: number): number {
  return Math.min(...frequenciesOf(s).map((f) => nextRunAfter(f, after)));
}

/** 「平日 9:00 / 土日 10:00」のような説明 */
export const describeSchedule = (s: Pick<Schedule, "frequency" | "extraFrequencies">) => frequenciesOf(s).map(describeFrequency).join(" / ");

export function describeFrequency(f: Frequency): string {
  switch (f.type) {
    case "daily":
      return `毎日 ${f.time}`;
    case "weekly": {
      const days = [...f.days].sort();
      const key = days.join(",");
      const label = key === "1,2,3,4,5" ? "平日" : key === "0,6" ? "土日" : key === "0,1,2,3,4,5,6" ? "毎日" : `毎週 ${days.map((d) => WEEKDAYS[d]).join("・") || "—"}`;
      return `${label} ${f.time}`;
    }
    case "hourly":
      return `${f.every} 時間ごと`;
    case "monthly":
      return `毎月 ${f.day >= 31 ? "月末" : `${f.day}日`} ${f.time}`;
  }
}

/** 「12/7」のような日付 */
export const dateLabel = (ts: number) => {
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()}`;
};

export interface Due {
  schedule: Schedule;
  /** 実行する（false なら、時刻を過ぎていたが追いかけ実行しないので、次の時刻だけ進める） */
  fire: boolean;
  next: number;
}

/** 時刻が来た定期タスク */
export function dueSchedules(data: AppData, now: number): Due[] {
  return data.schedules
    .filter((s) => s.enabled && s.nextRunAt <= now)
    .map((s) => ({ schedule: s, fire: s.catchUp || now - s.nextRunAt <= GRACE_MS, next: scheduleNextRun(s, now) }));
}

/**
 * 繰り返しを、同じ日の決め方ごとにまとめた説明にする（例: 「毎日 07:30・09:30」「平日 09:00」「3 時間ごと」）。
 * 一覧で、繰り返しが多くても短く見せるため
 */
export function groupFrequencies(list: Frequency[]): string[] {
  const groups = new Map<string, { label: string; times: string[] }>();
  const out: string[] = [];
  for (const f of list) {
    if (f.type === "hourly") {
      out.push(describeFrequency(f));
      continue;
    }
    // 時刻を除いた説明（「毎日」「平日」「毎週 月・水」「毎月 1日」）でまとめる
    const label = describeFrequency(f).replace(/\s*\d{2}:\d{2}$/, "");
    const g = groups.get(label) ?? { label, times: [] };
    if (!g.times.includes(f.time)) g.times.push(f.time);
    groups.set(label, g);
  }
  const keyed = [...groups.values()].map((g) => `${g.label} ${[...g.times].sort().join("・")}`);
  return [...keyed, ...[...new Set(out)]];
}
