import { describe, expect, it } from "vitest";
import { initialData } from "./data";
import { reducer, type State } from "./reducer";
import type { AppData, Project, Schedule } from "./types";

const sc: Schedule = {
  id: "s", title: "週報", target: "project", employeeId: "m", prompt: "週報を作る", autoApprove: false, planMode: "fixed",
  frequency: { type: "daily", time: "09:00" }, enabled: true, catchUp: true, nextRunAt: 0, createdAt: 0,
};
const plan = [{ key: "t1", title: "集める", prompt: "数字を集める", assigneeId: "a", after: [] }, { key: "t2", title: "書く", prompt: "まとめる", assigneeId: "b", after: ["t1"] }];
const project = (over: Partial<Project>): Project => ({ id: "p", title: "計画の確認", goal: "週報を作る", managerId: "m", status: "review", autoApprove: false, plan, createdAt: 0, updatedAt: 0, ...over });
const st = (d: Partial<AppData>): State => ({ loaded: true, live: {}, data: { ...initialData(), ...d } });

describe("定期タスクの計画を確認して決める", () => {
  it("計画の確認のプロジェクトを OK すると、計画を定期タスクに保存し、タスクは作らない", () => {
    const s = reducer(st({ schedules: [{ ...sc, planProjectId: "p" }], projects: [project({ planFor: "s", scheduleId: "s", planSummary: "集めて書く" })] }), { type: "approvePlan", id: "p", now: 5 });
    expect(s.data.tasks).toEqual([]);
    expect(s.data.projects[0].status).toBe("done");
    expect(s.data.schedules[0].approvedPlan).toEqual({ items: plan, summary: "集めて書く", at: 5 });
    expect(s.data.schedules[0].planProjectId).toBeUndefined();
  });
  it("ふつうのプロジェクトは今までどおり、OK するとタスクを作って始める", () => {
    const s = reducer(st({ projects: [project({})] }), { type: "approvePlan", id: "p", now: 5 });
    expect(s.data.tasks.map((t) => t.title)).toEqual(["集める", "書く"]);
    expect(s.data.projects[0].status).toBe("running");
  });
});
