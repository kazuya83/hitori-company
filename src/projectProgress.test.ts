import { describe, expect, it } from "vitest";
import { initialData } from "./data";
import { projectProgress } from "./workflow";
import type { Project, Task } from "./types";

const task = (id: string, over: Partial<Task>): Task => ({ id, title: id, prompt: "", assigneeId: "a", status: "todo", createdAt: 0, updatedAt: 0, dependsOn: [], autoStart: true, projectId: "p", ...over });
const project: Project = { id: "p", title: "P", goal: "g", managerId: "m", status: "running", autoApprove: false, plan: [], createdAt: 0, updatedAt: 0 };

describe("プロジェクトの進み具合", () => {
  it("完了・実行中・失敗を数え、見送ったタスクは数えない", () => {
    const d = { ...initialData(), tasks: [task("a", { status: "done" }), task("b", { status: "running", assigneeId: "x" }), task("c", { status: "failed" }), task("d", {}), task("e", { status: "todo", superseded: true })] };
    const pr = projectProgress(project, d);
    expect([pr.total, pr.done, pr.running, pr.failed]).toEqual([4, 1, 1, 1]);
    expect(pr.current).toEqual([{ title: "b", employeeId: "x" }]);
  });
  it("続きを頼んだあとは、今の回のタスクだけ数える", () => {
    const d = { ...initialData(), tasks: [task("old", { status: "done", createdAt: 1 }), task("new", { status: "todo", createdAt: 10 })] };
    expect(projectProgress({ ...project, followUps: [{ text: "続き", at: 5 }] }, d).total).toBe(1);
  });
});
