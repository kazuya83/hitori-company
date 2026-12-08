import { describe, expect, it } from "vitest";
import { continueAfterAutoHire, recoverStale, reducer, type State } from "./reducer";
import { parseCandidates } from "./hr";
import { initialData } from "./data";
import { emptyUsage, type AppData, type Employee, type HireRequest, type Run } from "./types";

const emp = (id: string, name: string, kind: Employee["kind"], departmentId?: string): Employee => ({
  id, name, kind, role: "", instructions: "", agent: "claude", model: "", workdir: `/w/${id}`, permissionMode: "acceptEdits",
  allowedTools: "", avatar: "preset:0", color: "#000", createdAt: 0, departmentId,
});
const ANSWER = '```json\n{"candidates":[{"name":"小林","role":"ライター","agent":"claude","avatar":1},{"name":"中村","role":"編集","agent":"claude","avatar":2},{"name":"松本","role":"校正","agent":"claude","avatar":3}]}\n```';
const base = (): AppData => ({
  ...initialData(),
  employees: [emp("m", "部長", "manager", "note"), emp("h", "人事部", "hr")],
  departments: [{ id: "note", name: "Note投稿部", icon: "pen", color: "#000", order: 0, createdAt: 0 }],
  projects: [{ id: "p", title: "記事", goal: "記事を書く", managerId: "m", status: "staffing", autoApprove: true, plan: [], createdAt: 0, updatedAt: 0, autoHire: true, hireRequestId: "q" }],
});
const req = (over: Partial<HireRequest> = {}): HireRequest => ({
  id: "q", hrId: "h", request: "採用", status: "thinking", candidates: [], createdAt: 0, auto: true, maxHires: 2, allowNone: true,
  workdir: "/w/m", departmentId: "note", projectId: "p", ...over,
});
const hireRun: Run = {
  id: "r", kind: "hire", taskId: "", taskTitle: "", employeeId: "h", agent: "claude", followUp: false, prompt: "", startedAt: 0,
  status: "running", costUsd: 0, usage: emptyUsage(), hireRequestId: "q", projectId: "p",
};

describe("自動の採用", () => {
  it("プロジェクト: 上から 2 人を部署に雇って、計画へ進む", () => {
    let s: State = { loaded: true, live: {}, data: { ...base(), hireRequests: [req()] } };
    s = reducer(s, { type: "runStarted", run: hireRun });
    s = reducer(s, { type: "runLine", runId: "r", line: JSON.stringify({ type: "result", subtype: "success", is_error: false, result: ANSWER, usage: {} }) });
    s = reducer(s, { type: "runExit", runId: "r", code: 0, cancelled: false });
    const hired = s.data.employees.filter((e) => e.kind === "member");
    expect(hired.map((e) => e.name)).toEqual(["小林", "中村"]);
    expect(hired.every((e) => e.departmentId === "note" && e.workdir === "/w/m")).toBe(true);
    expect(s.data.hireRequests[0].candidates.filter((c) => c.hiredId)).toHaveLength(2);
    expect(s.data.projects[0].status).toBe("planning");
    expect(s.data.projects[0].planRunId).toBeUndefined();
  });
  it("足りていれば（候補 0 人）、誰も雇わずに計画へ進む", () => {
    expect(parseCandidates('```json\n{"candidates":[]}\n```', base(), { allowNone: true })).toEqual([]);
    expect("error" in (parseCandidates('```json\n{"candidates":[]}\n```', base()) as object)).toBe(true);
    const d = continueAfterAutoHire({ ...base(), hireRequests: [req({ status: "ready" })] }, req({ status: "ready" }), 1);
    expect(d.employees).toHaveLength(2);
    expect(d.projects[0].status).toBe("planning");
  });
  it("採用に失敗しても、今のメンバーで計画へ進む（止めたプロジェクトは動かさない）", () => {
    const failed = req({ status: "failed", error: "x" });
    const d = continueAfterAutoHire({ ...base(), hireRequests: [failed] }, failed, 1);
    expect(d.projects[0].status).toBe("planning");
    expect(d.projects[0].error).toContain("今のメンバーで計画します");
    const cancelled = { ...base(), projects: [{ ...base().projects[0], status: "cancelled" as const }], hireRequests: [failed] };
    expect(continueAfterAutoHire(cancelled, failed, 1).projects[0].status).toBe("cancelled");
  });
  it("定期タスク: 雇った人を担当にして、タスクを作る", () => {
    const sc = { id: "s", title: "note", target: "task" as const, employeeId: "", prompt: "書く", autoApprove: true, frequency: { type: "daily" as const, time: "07:00" }, enabled: true, catchUp: true, nextRunAt: 0, createdAt: 0, autoHire: true };
    const r = req({ status: "ready", projectId: undefined, scheduleId: "s", maxHires: 1, request: "担当の採用: note（12/7）\n…", candidates: parseCandidates(ANSWER, base()) as HireRequest["candidates"] });
    const d = continueAfterAutoHire({ ...base(), schedules: [sc], hireRequests: [r] }, r, 1);
    const hired = d.employees.find((e) => e.name === "小林")!;
    expect(d.employees.filter((e) => e.kind === "member")).toHaveLength(1);
    expect(d.schedules[0].employeeId).toBe(hired.id);
    expect(d.tasks).toHaveLength(1);
    expect(d.tasks[0]).toMatchObject({ title: "note（12/7）", assigneeId: hired.id, autoStart: true, scheduleId: "s" });
  });
  it("アプリが閉じて中断した採用は失敗にして、プロジェクトは計画へ進める。順番待ちの相談はそのまま", () => {
    const d = recoverStale({ ...base(), hireRequests: [req({ runId: "r" }), req({ id: "w", projectId: undefined })] });
    expect(d.hireRequests[0].status).toBe("failed");
    expect(d.projects[0].status).toBe("planning");
    expect(d.hireRequests[1].status).toBe("thinking");
  });
});
