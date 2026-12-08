import { describe, expect, it } from "vitest";
import { initialData } from "./data";
import { recoverStale } from "./reducer";
import { autoResumable, interruptedRuns, MAX_AUTO_RESUME, RESUME_TEXT, resumeInterrupted } from "./resume";
import { migrate } from "./data";
import { emptyUsage, type AppData, type Employee, type Project, type Run, type Task } from "./types";

const emp = (id: string, kind: Employee["kind"] = "member"): Employee => ({
  id, name: id, kind, role: "", instructions: "", agent: "claude", model: "", workdir: "/tmp", permissionMode: "acceptEdits", allowedTools: "",
  avatar: "preset:0", color: "#000", createdAt: 0,
});
const run = (over: Partial<Run>): Run => ({
  id: "r", kind: "task", taskId: "", taskTitle: "", employeeId: "a", agent: "claude", followUp: false, prompt: "",
  startedAt: 0, status: "running", costUsd: 0, usage: emptyUsage(), ...over,
});
const task = (id: string, over: Partial<Task> = {}): Task => ({
  id, title: id, prompt: "", assigneeId: "a", status: "running", createdAt: 0, updatedAt: 0, dependsOn: [], autoStart: false, ...over,
});
const project = (over: Partial<Project>): Project => ({
  id: "p", title: "P", goal: "g", managerId: "m", status: "running", autoApprove: false, plan: [], createdAt: 0, updatedAt: 0, ...over,
});

const crashed = (): AppData =>
  recoverStale({
    ...initialData(),
    employees: [emp("a"), emp("m", "manager")],
    tasks: [task("t1", { lastRunId: "r1", projectId: "p" }), task("t2", { lastRunId: "r2" })],
    projects: [project({}), project({ id: "q", status: "planning", planRunId: "r3" })],
    runs: [
      run({ id: "r1", taskId: "t1", projectId: "p", sessionId: "s1" }),
      run({ id: "r2", taskId: "t2" }), // 会話が始まる前に落ちた
      run({ id: "r3", kind: "plan", projectId: "q", employeeId: "m" }),
      run({ id: "r0", taskId: "t1", status: "success" }),
    ],
  }, 1);

describe("中断した作業の再開", () => {
  it("落ちたときに動いていた実行を、中断したものとして見つける", () => {
    expect(interruptedRuns(crashed()).map((r) => r.id)).toEqual(["r1", "r2", "r3"]);
  });
  it("タスクは会話があれば続きから、なければ最初から。計画はやり直す", () => {
    const d = resumeInterrupted(crashed(), ["r1", "r2", "r3"], 2);
    const t1 = d.tasks.find((t) => t.id === "t1")!;
    const t2 = d.tasks.find((t) => t.id === "t2")!;
    expect([t1.status, t1.queuedFollowUp?.text]).toEqual(["failed", RESUME_TEXT]);
    expect([t2.status, t2.autoStart, t2.queuedFollowUp]).toEqual(["todo", true, undefined]);
    const q = d.projects.find((p) => p.id === "q")!;
    expect([q.status, q.planRunId, q.error]).toEqual(["planning", undefined, undefined]);
    expect(interruptedRuns(d)).toEqual([]);
  });
  it("このままにすると、もう出さない。担当のエージェントが変わっていたら最初から", () => {
    const base = crashed();
    const changed = { ...base, employees: base.employees.map((e) => (e.id === "a" ? { ...e, agent: "codex" as const } : e)) };
    const d = resumeInterrupted(changed, ["r1"]);
    expect(d.tasks.find((t) => t.id === "t1")!.status).toBe("todo");
    expect(d.tasks.find((t) => t.id === "t1")!.queuedFollowUp).toBeUndefined();
    expect(interruptedRuns(d).map((r) => r.id)).toEqual(["r2", "r3"]);
  });
  it("同じタスクの再開がくり返し中断するときは、自動では再開しない", () => {
    const base = crashed();
    expect(autoResumable(base).map((r) => r.id)).toEqual(["r1", "r2", "r3"]);
    const again = (n: number): AppData => {
      const extra = Array.from({ length: n }, (_, i) =>
        run({ id: `x${i}`, taskId: "t1", projectId: "p", sessionId: "s1", followUp: true, prompt: RESUME_TEXT, startedAt: 10 + i, status: "error", interrupted: true }),
      );
      return { ...base, runs: [...base.runs, ...extra], tasks: base.tasks.map((t) => (t.id === "t1" ? { ...t, lastRunId: `x${n - 1}` } : t)) };
    };
    expect(autoResumable(again(MAX_AUTO_RESUME - 1)).some((r) => r.taskId === "t1")).toBe(true);
    expect(autoResumable(again(MAX_AUTO_RESUME)).some((r) => r.taskId === "t1")).toBe(false);
    // 画面からは再開できる
    expect(interruptedRuns(again(MAX_AUTO_RESUME)).some((r) => r.taskId === "t1")).toBe(true);
  });
  it("自動で再開するのが基本（前の版のデータでもオンにする）", () => {
    expect(migrate({ version: 6, settings: { autoResume: false } }).settings.autoResume).toBe(true);
    expect(migrate({ version: 7, settings: { autoResume: false } }).settings.autoResume).toBe(false);
    expect(initialData().settings.autoResume).toBe(true);
  });
});
