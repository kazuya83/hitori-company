import type { Run, Usage } from "./types";
import { emptyUsage } from "./types";

export const totalTokens = (u: Usage) => u.input + u.output + u.cacheRead + u.cacheWrite;

export const addUsage = (a: Usage, b: Usage): Usage => ({
  input: a.input + b.input,
  output: a.output + b.output,
  cacheRead: a.cacheRead + b.cacheRead,
  cacheWrite: a.cacheWrite + b.cacheWrite,
});

export function dayKey(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export interface Bucket {
  key: string;
  costUsd: number;
  usage: Usage;
  runs: number;
}

export function byEmployee(runs: Run[]): Map<string, Bucket> {
  const m = new Map<string, Bucket>();
  for (const r of runs) {
    const b = m.get(r.employeeId) ?? { key: r.employeeId, costUsd: 0, usage: emptyUsage(), runs: 0 };
    b.costUsd += r.costUsd;
    b.usage = addUsage(b.usage, r.usage);
    b.runs += 1;
    m.set(r.employeeId, b);
  }
  return m;
}

/** 直近 days 日を古い順に並べる（実行のない日も 0 で入れる） */
export function byDay(runs: Run[], days: number, now = Date.now()): Bucket[] {
  const out: Bucket[] = [];
  const index = new Map<string, Bucket>();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now);
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - i);
    const b = { key: dayKey(d.getTime()), costUsd: 0, usage: emptyUsage(), runs: 0 };
    out.push(b);
    index.set(b.key, b);
  }
  for (const r of runs) {
    const b = index.get(dayKey(r.startedAt));
    if (!b) continue;
    b.costUsd += r.costUsd;
    b.usage = addUsage(b.usage, r.usage);
    b.runs += 1;
  }
  return out;
}

export const fmtUsd = (n: number) => `$${n < 1 ? n.toFixed(4) : n.toFixed(2)}`;
export const fmtNum = (n: number) =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(2)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
export const fmtTime = (ts: number) =>
  new Date(ts).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
export const fmtDuration = (ms: number) => {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s}秒` : `${Math.floor(s / 60)}分${s % 60}秒`;
};
