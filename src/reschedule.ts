// 定期タスクの時刻を、エージェントが解析して自動で変える（ユーザーが定期タスクごとにオンにしたときだけ）
// エージェントには、最後に ```schedule のコードブロックで「新しい時刻（ことば）」と理由を書いてもらう
import { describeSchedule, frequenciesOf, scheduleNextRun, withFrequencies } from "./schedule";
import { parseScheduleText } from "./scheduleText";
import type { AppData, Frequency, Run, Schedule } from "./types";

/** 1 つの定期タスクに持てる繰り返しの上限（変な返事で増えすぎないように） */
const MAX_FREQS = 20;

/** エージェントへのお願い（時刻の自動変更がオンの定期タスクの回だけ付ける） */
export function rescheduleInstruction(sc: Schedule): string {
  return `# 実行する時刻の見直し
この仕事は定期タスク「${sc.title}」として、いま「${describeSchedule(sc)}」に実行しています。
作業の中でわかったこと（例: 見られている時間帯・反応のよい曜日）から、実行する時刻を変えたほうがよいと判断したときだけ、報告の最後に次の形のコードブロックで書いてください（変えなくてよいときは書かないでください）。schedule は「平日の9時と18時、土日は10時」「毎週月・水・金の8時」「3時間ごと」「毎月1日の10時」のような日本語で、全部の時刻を書いてください。
\`\`\`schedule
{"schedule": "新しい時刻（ことば）", "reason": "変える理由（1〜2 文）"}
\`\`\``;
}

const BLOCK = /```schedule[^\n]*\n([\s\S]*?)```/;

/** 返事から、新しい時刻と理由を読み取る。読めなければ null */
export function parseReschedule(text: string): { frequencies: Frequency[]; schedule: string; reason: string } | null {
  const m = BLOCK.exec(text ?? "");
  if (!m) return null;
  let schedule = "";
  let reason = "";
  try {
    const json = JSON.parse(m[1].trim());
    schedule = String(json?.schedule ?? "").trim();
    reason = String(json?.reason ?? "").trim();
  } catch {
    // JSON でなければ、中身をそのままことばとして読む
    schedule = m[1].trim();
  }
  const parsed = schedule ? parseScheduleText(schedule) : null;
  if (!parsed?.frequencies.length) return null;
  return { frequencies: parsed.frequencies.slice(0, MAX_FREQS), schedule, reason };
}

/** 時刻の決め方のブロックを取り除いた文（表示用） */
export const withoutSchedule = (text: string) => text.replace(new RegExp(BLOCK.source, "g"), "").replace(/\n{3,}/g, "\n\n").trim();

/** 実行が終わったとき: その実行が定期タスクの回で、時刻の自動変更がオンなら、新しい時刻に変える */
export function applyRescheduleFromRun(data: AppData, run: Run, now: number): AppData {
  if (!run.resultText) return data;
  const scheduleId =
    run.kind === "task"
      ? data.tasks.find((t) => t.id === run.taskId)?.scheduleId
      : run.kind === "report"
        ? data.projects.find((p) => p.id === run.projectId)?.scheduleId
        : undefined;
  const sc = scheduleId ? data.schedules.find((s) => s.id === scheduleId) : undefined;
  if (!sc?.autoReschedule) return data;
  const r = parseReschedule(run.resultText);
  if (!r) return data;
  const before = frequenciesOf(sc);
  if (JSON.stringify(before) === JSON.stringify(r.frequencies)) return data;
  const next = withFrequencies(sc, r.frequencies);
  const entry = { at: now, before, after: r.frequencies, reason: r.reason, runId: run.id };
  return {
    ...data,
    schedules: data.schedules.map((s) =>
      s.id === sc.id ? { ...next, nextRunAt: scheduleNextRun(next, now), rescheduleLog: [...(s.rescheduleLog ?? []), entry].slice(-20) } : s,
    ),
  };
}

/** 自動で変えた時刻を、変える前に戻す */
export function undoReschedule(sc: Schedule, now = Date.now()): Schedule {
  const log = sc.rescheduleLog ?? [];
  const last = log[log.length - 1];
  if (!last) return sc;
  const back = withFrequencies(sc, last.before);
  return { ...back, nextRunAt: scheduleNextRun(back, now), rescheduleLog: log.slice(0, -1) };
}
