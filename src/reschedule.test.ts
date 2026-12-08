import { describe, expect, it } from "vitest";
import { initialData } from "./data";
import { reducer, type State } from "./reducer";
import { parseReschedule, rescheduleInstruction, undoReschedule } from "./reschedule";
import { describeSchedule } from "./schedule";
import { withoutQuestions } from "./questions";
import { emptyUsage, type AppData, type Run, type Schedule, type Task } from "./types";

const sc = (over: Partial<Schedule> = {}): Schedule => ({
  id: "s", title: "動画を投稿", target: "task", employeeId: "a", prompt: "投稿する", autoApprove: true,
  frequency: { type: "daily", time: "07:00" }, enabled: true, catchUp: true, nextRunAt: 0, createdAt: 0, autoReschedule: true, ...over,
});
const task: Task = { id: "t", title: "動画を投稿（12/7）", prompt: "", assigneeId: "a", status: "running", createdAt: 0, updatedAt: 0, dependsOn: [], autoStart: true, scheduleId: "s", lastRunId: "r" };
const REPLY = '投稿しました。夜のほうが見られています。\n```schedule\n{"schedule": "平日の19時と、土日は10時", "reason": "夜と週末の朝に再生が多いため"}\n```';
const run = (resultText: string): Run => ({ id: "r", kind: "task", taskId: "t", taskTitle: "", employeeId: "a", agent: "claude", followUp: false, prompt: "", startedAt: 0, status: "running", costUsd: 0, usage: emptyUsage(), resultText });
const st = (d: Partial<AppData>): State => ({ loaded: true, live: {}, data: { ...initialData(), ...d } });

describe("定期タスクの時刻の自動変更", () => {
  it("返事の schedule ブロックから、新しい時刻と理由を読み取る。表示からはブロックを消す", () => {
    const r = parseReschedule(REPLY)!;
    expect(describeSchedule({ frequency: r.frequencies[0], extraFrequencies: r.frequencies.slice(1) })).toBe("平日 19:00 / 土日 10:00");
    expect(r.reason).toBe("夜と週末の朝に再生が多いため");
    expect(withoutQuestions(REPLY)).toBe("投稿しました。夜のほうが見られています。");
    expect(parseReschedule("ブロックなし")).toBeNull();
  });
  it("オンなら、回が終わったときに時刻を変え、記録を残す。元に戻せる", () => {
    const s = reducer(st({ schedules: [sc()], tasks: [task], runs: [run(REPLY)] }), { type: "runExit", runId: "r", code: 0, cancelled: false, now: 1000 });
    const after = s.data.schedules[0];
    expect(describeSchedule(after)).toBe("平日 19:00 / 土日 10:00");
    expect(after.nextRunAt).toBeGreaterThan(1000);
    expect(after.rescheduleLog?.[0]).toMatchObject({ reason: "夜と週末の朝に再生が多いため", runId: "r", before: [{ type: "daily", time: "07:00" }] });
    const back = undoReschedule(after, 2000);
    expect(describeSchedule(back)).toBe("毎日 07:00");
    expect(back.rescheduleLog).toEqual([]);
  });
  it("オフなら変えない", () => {
    const s = reducer(st({ schedules: [sc({ autoReschedule: false })], tasks: [task], runs: [run(REPLY)] }), { type: "runExit", runId: "r", code: 0, cancelled: false, now: 1000 });
    expect(describeSchedule(s.data.schedules[0])).toBe("毎日 07:00");
  });
  it("エージェントへの指示に、今の時刻と書き方が入る", () => {
    const t = rescheduleInstruction(sc());
    expect(t).toContain("毎日 07:00");
    expect(t).toContain("```schedule");
  });
});
