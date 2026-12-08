import { describe, expect, it } from "vitest";
import { initialData } from "./data";
import { attentionByEmployee, pendingAttention } from "./attention";
import { emptyUsage, type AppData, type Project, type Run, type Task } from "./types";

const run = (over: Partial<Run>): Run => ({
  id: "r", kind: "task", taskId: "", taskTitle: "", employeeId: "a", agent: "claude", followUp: false, prompt: "",
  startedAt: 0, status: "success", costUsd: 0, usage: emptyUsage(), ...over,
});
const task = (id: string, over: Partial<Task> = {}): Task => ({
  id, title: id, prompt: "", assigneeId: "a", status: "done", createdAt: 0, updatedAt: 0, dependsOn: [], autoStart: true, ...over,
});
const project: Project = { id: "p", title: "目標", goal: "g", managerId: "m", status: "done", autoApprove: false, plan: [], createdAt: 0, updatedAt: 0, reportRunId: "rep" };
const q = [{ question: "どちらにしますか？", options: ["A", "B"] }];
const data = (over: Partial<AppData>): AppData => ({ ...initialData(), ...over });

describe("対応が必要なこと", () => {
  it("タスクの最後の実行の質問・許可と、最終報告の質問を集める", () => {
    const d = data({
      tasks: [task("t1", { lastRunId: "r1" }), task("t2", { lastRunId: "r2" })],
      projects: [project],
      runs: [
        run({ id: "r0", taskId: "t1", questions: q }), // 古い実行
        run({ id: "r1", taskId: "t1", questions: q, denials: ["Bash: npm i"] }),
        run({ id: "r2", taskId: "t2", employeeId: "b", questions: q, answered: true }),
        run({ id: "rep", kind: "report", projectId: "p", employeeId: "m", questions: q }),
      ],
    });
    const list = pendingAttention(d);
    expect(list.map((a) => `${a.run.id}:${a.kind}`)).toEqual(["r1:denial", "r1:question", "rep:question"]);
    const by = attentionByEmployee(d);
    expect(by.get("a")?.length).toBe(2);
    expect(by.get("m")?.length).toBe(1);
    expect(by.has("b")).toBe(false);
  });
  it("同じ実行の質問と許可は、片方に対応して続きが動いても、もう片方が残る", () => {
    const d = data({
      tasks: [task("t1", { lastRunId: "r2" })],
      runs: [
        run({ id: "r1", taskId: "t1", startedAt: 1, questions: q, denials: ["Bash: npm i"], answered: true }),
        run({ id: "r2", taskId: "t1", startedAt: 2, followUp: true }),
      ],
    });
    expect(pendingAttention(d).map((a) => `${a.run.id}:${a.kind}`)).toEqual(["r1:denial"]);
    // 最初からやり直したら、前の会話のものは出さない
    const again = { ...d, runs: [...d.runs, run({ id: "r3", taskId: "t1", startedAt: 3 })], tasks: [task("t1", { lastRunId: "r3" })] };
    expect(pendingAttention(again)).toEqual([]);
  });
  it("プロジェクトのタスクの質問・許可は、マネージャーのところに集まる", () => {
    const d = data({
      employees: [{ id: "m", name: "部長", kind: "manager" } as AppData["employees"][number]],
      tasks: [task("t1", { lastRunId: "r1", projectId: "p" })],
      projects: [{ ...project, reportRunId: undefined }],
      runs: [run({ id: "r1", taskId: "t1", projectId: "p", denials: ["Bash: npm i"] })],
    });
    const by = attentionByEmployee(d);
    expect(by.get("m")?.length).toBe(1);
    expect(by.has("a")).toBe(false);
  });
  it("実行中・やり直し済みのタスクは出さない", () => {
    const d = data({
      tasks: [task("t1", { lastRunId: "r1", superseded: true }), task("t2", { lastRunId: "r2" })],
      runs: [run({ id: "r1", taskId: "t1", questions: q }), run({ id: "r2", taskId: "t2", status: "running", questions: q })],
    });
    expect(pendingAttention(d)).toEqual([]);
  });
});

describe("顔をクリックしたときの対応", () => {
  it("メンバー本人にも、マネージャーにも出る", async () => {
    const { attentionForPerson } = await import("./attention");
    const d = data({
      employees: [{ id: "m", name: "部長", kind: "manager" } as AppData["employees"][number]],
      tasks: [task("t1", { lastRunId: "r1", projectId: "p" })],
      projects: [{ ...project, reportRunId: undefined }],
      runs: [run({ id: "r1", taskId: "t1", projectId: "p", denials: ["Bash: npm i"] })],
    });
    expect(attentionForPerson(d, "m").length).toBe(1);
    expect(attentionForPerson(d, "a").length).toBe(1);
    expect(attentionForPerson(d, "b").length).toBe(0);
  });
});
