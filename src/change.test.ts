import { describe, expect, it } from "vitest";
import { initialData } from "./data";
import { reducer, type State } from "./reducer";
import { goalWithContext, projectProgress } from "./workflow";
import type { AppData, Project, Task } from "./types";

const task = (id: string, status: Task["status"]): Task => ({ id, title: id, prompt: "", assigneeId: "a", status, createdAt: 0, updatedAt: 0, dependsOn: [], autoStart: true, projectId: "p" });
const project: Project = { id: "p", title: "P", goal: "ログイン画面を作る", managerId: "m", status: "running", autoApprove: false, plan: [], createdAt: 0, updatedAt: 0 };
const st = (d: Partial<AppData>): State => ({ loaded: true, live: {}, data: { ...initialData(), ...d } });
const base = () => st({ projects: [project], tasks: [task("済み", "done"), task("作業中", "running"), task("まだ", "todo"), task("失敗", "failed")] });

describe("途中で変更を伝える", () => {
  it("終わったタスクは残し、まだのタスクは見送り、作業中は続ける。マネージャーが計画し直す", () => {
    const s = reducer(base(), { type: "changeProject", id: "p", text: "Google でもログインしたい", stopRunning: false, now: 10 });
    const by = Object.fromEntries(s.data.tasks.map((t) => [t.id, !!t.superseded]));
    expect(by).toEqual({ 済み: false, 作業中: false, まだ: true, 失敗: true });
    const p = s.data.projects[0];
    expect(p.status).toBe("planning");
    expect(p.followUps).toEqual([{ text: "Google でもログインしたい", at: 10, change: true }]);
    const g = goalWithContext(p, s.data);
    expect(g).toContain("# 途中の変更の指示");
    expect(g).toContain("# いま作業中のタスク（終わるまで続く。繰り返さないこと）\n- 作業中");
    expect(g).toContain("- 済み");
    // 作業中のまま続けるタスクは、進み具合に数える
    expect(projectProgress({ ...p, status: "running" }, s.data).running).toBe(1);
  });
  it("作業中も止めるなら、作業中のタスクも見送る", () => {
    const s = reducer(base(), { type: "changeProject", id: "p", text: "やり直し", stopRunning: true, now: 10 });
    expect(s.data.tasks.find((t) => t.id === "作業中")!.superseded).toBe(true);
  });
  it("進めている途中のプロジェクトだけ。空の指示は無視する", () => {
    expect(reducer(base(), { type: "changeProject", id: "p", text: "  ", stopRunning: false }).data.projects[0].status).toBe("running");
    const done = st({ projects: [{ ...project, status: "done" }] });
    expect(reducer(done, { type: "changeProject", id: "p", text: "x", stopRunning: false }).data.projects[0].status).toBe("done");
  });
});
