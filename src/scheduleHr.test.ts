import { describe, expect, it } from "vitest";
import { describeFrequency, dueSchedules, nextRunAfter, GRACE_MS } from "./schedule";
import { buildHirePrompt, parseCandidates } from "./hr";
import { initialData, migrate } from "./data";
import { reducer, recoverStale, type State } from "./reducer";
import { emptyUsage, type AppData, type Employee, type Run, type Schedule } from "./types";

const at = (y: number, mo: number, d: number, h: number, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();

describe("次に実行する時刻", () => {
  it("毎日: 今日の時刻を過ぎていれば明日", () => {
    expect(nextRunAfter({ type: "daily", time: "07:00" }, at(2026, 12, 7, 6))).toBe(at(2026, 12, 7, 7));
    expect(nextRunAfter({ type: "daily", time: "07:00" }, at(2026, 12, 7, 7))).toBe(at(2026, 12, 8, 7));
  });
  it("毎週: 選んだ曜日の次の時刻（2026/12/7 は月曜）", () => {
    const f = { type: "weekly" as const, days: [3, 5], time: "18:30" };
    expect(new Date(at(2026, 12, 7, 12)).getDay()).toBe(1);
    expect(nextRunAfter(f, at(2026, 12, 7, 12))).toBe(at(2026, 12, 9, 18, 30));
    expect(nextRunAfter(f, at(2026, 12, 11, 19))).toBe(at(2026, 12, 16, 18, 30));
  });
  it("〇時間ごと", () => {
    expect(nextRunAfter({ type: "hourly", every: 3 }, 1000)).toBe(1000 + 3 * 3600 * 1000);
  });
  it("説明", () => {
    expect(describeFrequency({ type: "weekly", days: [5, 1], time: "09:00" })).toBe("毎週 月・金 09:00");
    expect(describeFrequency({ type: "daily", time: "07:00" })).toBe("毎日 07:00");
  });
});

const sched = (over: Partial<Schedule> = {}): Schedule => ({
  id: "s", title: "note", target: "task", employeeId: "a", prompt: "書く", autoApprove: true, frequency: { type: "daily", time: "07:00" },
  enabled: true, catchUp: false, nextRunAt: 1000, createdAt: 0, ...over,
});

describe("時刻が来た定期タスク", () => {
  const data = (s: Schedule): AppData => ({ ...initialData(), schedules: [s] });
  it("時刻ちょうどなら実行し、次の時刻を決める", () => {
    const [d] = dueSchedules(data(sched()), 1000 + 1000);
    expect(d.fire).toBe(true);
    expect(d.next).toBeGreaterThan(2000);
  });
  it("アプリを閉じていて過ぎたものは、追いかけ実行がオフなら飛ばす", () => {
    expect(dueSchedules(data(sched()), 1000 + GRACE_MS + 1)[0].fire).toBe(false);
    expect(dueSchedules(data(sched({ catchUp: true })), 1000 + GRACE_MS + 1)[0].fire).toBe(true);
  });
  it("オフのもの・まだのものは出ない", () => {
    expect(dueSchedules(data(sched({ enabled: false })), 5000)).toHaveLength(0);
    expect(dueSchedules(data(sched({ nextRunAt: 9000 })), 5000)).toHaveLength(0);
  });
});

const emp = (id: string, name: string, kind: Employee["kind"] = "member"): Employee => ({
  id, name, kind, role: kind === "hr" ? "人事" : "エンジニア", instructions: "", agent: "claude", model: "", workdir: "/w",
  permissionMode: "acceptEdits", allowedTools: "", avatar: "preset:0", color: "#000", createdAt: 0,
});

describe("人事", () => {
  const base = (): AppData => ({ ...initialData(), employees: [emp("h", "人事部", "hr"), emp("a", "小林")] });
  const ANSWER = '```json\n{"candidates":[{"name":"小林","role":"ライター","instructions":"書く","agent":"codex","permissionMode":"weird","avatar":13,"reason":"足りない"},{"name":"","role":"x"},{"name":"中村さん","role":"編集","agent":"claude","permissionMode":"plan","avatar":2}]}\n```';

  it("指示にチームと使えるエージェントが入る", () => {
    const p = buildHirePrompt(base().employees[0], "ライターがほしい", base());
    expect(p).toContain("ライターがほしい");
    expect(p).toContain("小林");
    expect(p).toContain('"claude"');
    expect(p).not.toContain('"codex"');
  });
  it("候補を読み取り、名前の重なり・使えないエージェント・おかしな値を直す", () => {
    const c = parseCandidates(ANSWER, base());
    if ("error" in c) throw new Error(c.error);
    expect(c).toHaveLength(2);
    expect(c[0].name).toBe("小林2");
    expect(c[0].agent).toBe("claude");
    expect(c[0].permissionMode).toBe("acceptEdits");
    expect(c[0].avatar).toBe("preset:13");
    expect(c[1].name).toBe("中村");
    // 計画だけ（plan）の社員は仕事ができないので、採用するときはファイルの編集を許可にする
    expect(c[1].permissionMode).toBe("acceptEdits");
  });
  it("相談 → 候補がそろう（流れ）", () => {
    const run: Run = {
      id: "r", kind: "hire", taskId: "", taskTitle: "", employeeId: "h", agent: "claude", followUp: false, prompt: "",
      startedAt: 0, status: "running", costUsd: 0, usage: emptyUsage(), hireRequestId: "q",
    };
    let s: State = { loaded: true, live: {}, data: { ...base(), hireRequests: [{ id: "q", hrId: "h", request: "ほしい", status: "thinking", candidates: [], createdAt: 0 }] } };
    s = reducer(s, { type: "runStarted", run });
    expect(s.data.hireRequests[0].runId).toBe("r");
    s = reducer(s, { type: "runLine", runId: "r", line: JSON.stringify({ type: "result", subtype: "success", is_error: false, result: ANSWER, usage: {} }) });
    s = reducer(s, { type: "runExit", runId: "r", code: 0, cancelled: false });
    expect(s.data.hireRequests[0].status).toBe("ready");
    expect(s.data.hireRequests[0].candidates).toHaveLength(2);
    s = reducer(s, { type: "markHired", requestId: "q", index: 1, employeeId: "new" });
    expect(s.data.hireRequests[0].candidates[1].hiredId).toBe("new");
  });
  it("前回アプリが閉じたときに相談中だったものは失敗にする", () => {
    const d = recoverStale({ ...base(), hireRequests: [{ id: "q", hrId: "h", request: "", status: "thinking", candidates: [], createdAt: 0, runId: "r" }] });
    expect(d.hireRequests[0].status).toBe("failed");
  });
});

describe("定期タスクの記録", () => {
  it("実行したら次の時刻と前回の時刻を残す", () => {
    let s: State = { loaded: true, live: {}, data: { ...initialData(), schedules: [sched()] } };
    s = reducer(s, { type: "scheduleRan", id: "s", fired: true, next: 99, now: 50 });
    expect(s.data.schedules[0].nextRunAt).toBe(99);
    expect(s.data.schedules[0].lastRunAt).toBe(50);
  });
  it("前の版のデータに定期タスクと採用の相談を足す", () => {
    const d = migrate({ version: 3, employees: [{ id: "e", name: "a", kind: "hr" }], tasks: [], runs: [], projects: [] });
    expect(d.version).toBe(7);
    expect(d.schedules).toEqual([]);
    expect(d.hireRequests).toEqual([]);
    expect(d.employees[0].kind).toBe("hr");
  });
});
