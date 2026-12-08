import { describe, expect, it } from "vitest";
import { reducer, type State } from "./reducer";
import { initialData } from "./data";
import { blockedOf, buildPlanPrompt, handoffsFor, parsePlan, projectsToReport, readyTasks } from "./workflow";
import { buildPrompt } from "./prompt";
import { emptyUsage, type AppData, type Employee, type Project, type Run, type Task } from "./types";

const emp = (id: string, name: string, kind: Employee["kind"] = "member"): Employee => ({
  id, name, kind, role: kind === "manager" ? "マネージャー" : "エンジニア", instructions: "", agent: "claude", model: "",
  workdir: "/tmp", permissionMode: "acceptEdits", allowedTools: "", avatar: "preset:0", color: "#000", createdAt: 0,
});
const boss = emp("m", "部長", "manager");
const sato = emp("a", "佐藤");
const suzuki = emp("b", "鈴木");
const task = (id: string, over: Partial<Task> = {}): Task => ({
  id, title: id, prompt: "", assigneeId: "a", status: "todo", createdAt: 0, updatedAt: 0, dependsOn: [], autoStart: true, ...over,
});
const run = (over: Partial<Run>): Run => ({
  id: "r", kind: "task", taskId: "", taskTitle: "", employeeId: "a", agent: "claude", followUp: false, prompt: "",
  startedAt: 0, status: "running", costUsd: 0, usage: emptyUsage(), ...over,
});
const project = (over: Partial<Project> = {}): Project => ({
  id: "p", title: "目標", goal: "ログイン機能を作る", managerId: "m", status: "planning", autoApprove: false, plan: [], createdAt: 0, updatedAt: 0, ...over,
});
const data = (over: Partial<AppData>): AppData => ({ ...initialData(), employees: [boss, sato, suzuki], ...over });
const st = (d: AppData): State => ({ loaded: true, data: d, live: {} });

const PLAN = `計画です。
\`\`\`json
{"summary":"作ってから見てもらう","tasks":[
 {"key":"t1","title":"画面を作る","assignee":"佐藤","prompt":"ログイン画面を作る","after":[]},
 {"key":"t2","title":"レビュー","assignee":"鈴木さん","prompt":"見る","after":["t1","t9"]},
 {"key":"t3","title":"直す","assignee":"誰か","prompt":"直す","after":["t3"]}
]}
\`\`\``;

describe("計画の読み取り", () => {
  it("担当を名前で結び付け、知らない・後ろの key は前のタスクにしない", () => {
    const r = parsePlan(PLAN, [sato, suzuki]);
    if ("error" in r) throw new Error(r.error);
    expect(r.summary).toBe("作ってから見てもらう");
    expect(r.items.map((i) => i.assigneeId)).toEqual(["a", "b", null]);
    expect(r.items[1].after).toEqual(["t1"]);
    expect(r.items[2].after).toEqual([]);
  });
  it("JSON がなければエラー", () => {
    expect("error" in parsePlan("できません", [sato])).toBe(true);
  });
  it("計画の指示にメンバーと目標が入る（マネージャーは入らない）", () => {
    const p = buildPlanPrompt(boss, "ログイン機能を作る", [sato, suzuki]);
    expect(p).toContain("名前: 佐藤");
    expect(p).toContain("ログイン機能を作る");
    expect(p).not.toContain("名前: 部長");
  });
});

describe("プロジェクトの流れ", () => {
  it("計画 → 承認 → タスクができる", () => {
    let s = st(data({ projects: [project()] }));
    s = reducer(s, { type: "runStarted", run: run({ id: "pr", kind: "plan", projectId: "p", employeeId: "m" }) });
    s = reducer(s, { type: "runLine", runId: "pr", line: JSON.stringify({ type: "result", subtype: "success", is_error: false, result: PLAN, usage: {} }) });
    s = reducer(s, { type: "runExit", runId: "pr", code: 0, cancelled: false });
    expect(s.data.projects[0].status).toBe("review");
    expect(s.data.projects[0].plan).toHaveLength(3);
    expect(s.data.tasks).toHaveLength(0);
    s = reducer(s, { type: "approvePlan", id: "p" });
    expect(s.data.projects[0].status).toBe("running");
    expect(s.data.tasks).toHaveLength(3);
    const [t1, t2] = s.data.tasks;
    expect(t2.dependsOn).toEqual([t1.id]);
    expect(t1.projectId).toBe("p");
    expect(t1.autoStart).toBe(true);
  });
  it("自動で承認する設定なら、そのまま始まる", () => {
    let s = st(data({ projects: [project({ autoApprove: true })] }));
    s = reducer(s, { type: "runStarted", run: run({ id: "pr", kind: "plan", projectId: "p", employeeId: "m" }) });
    s = reducer(s, { type: "runLine", runId: "pr", line: JSON.stringify({ type: "result", subtype: "success", is_error: false, result: PLAN, usage: {} }) });
    s = reducer(s, { type: "runExit", runId: "pr", code: 0, cancelled: false });
    expect(s.data.projects[0].status).toBe("running");
    expect(s.data.tasks).toHaveLength(3);
  });
  it("計画を読めなければ失敗", () => {
    let s = st(data({ projects: [project()] }));
    s = reducer(s, { type: "runStarted", run: run({ id: "pr", kind: "plan", projectId: "p", employeeId: "m" }) });
    s = reducer(s, { type: "runLine", runId: "pr", line: JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "むり", usage: {} }) });
    s = reducer(s, { type: "runExit", runId: "pr", code: 0, cancelled: false });
    expect(s.data.projects[0].status).toBe("failed");
  });
  it("最終報告で完了", () => {
    let s = st(data({ projects: [project({ status: "running" })] }));
    s = reducer(s, { type: "runStarted", run: run({ id: "rr", kind: "report", projectId: "p", employeeId: "m" }) });
    expect(s.data.projects[0].status).toBe("reporting");
    s = reducer(s, { type: "runLine", runId: "rr", line: JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "できました", usage: {} }) });
    s = reducer(s, { type: "runExit", runId: "rr", code: 0, cancelled: false });
    expect(s.data.projects[0].status).toBe("done");
    expect(s.data.projects[0].report).toBe("できました");
  });
});

describe("順番待ちと引き継ぎ", () => {
  const base = () =>
    data({
      projects: [project({ status: "running" })],
      tasks: [
        task("t1", { projectId: "p", status: "done", lastRunId: "r1" }),
        task("t2", { projectId: "p", assigneeId: "b", dependsOn: ["t1"] }),
        task("t3", { projectId: "p", dependsOn: ["t2"] }),
        task("t4", { assigneeId: "a" }),
        task("t5", { assigneeId: "a" }),
      ],
      runs: [run({ id: "r1", taskId: "t1", status: "success", resultText: "画面を作りました", employeeId: "a" })],
    });
  it("前が終わったものだけ、同じ社員は 1 件ずつ始める", () => {
    expect(readyTasks(base(), new Set()).map((t) => t.id)).toEqual(["t2", "t4"]);
    expect(readyTasks(base(), new Set(["a"])).map((t) => t.id)).toEqual(["t2"]);
  });
  it("前のタスク待ち・失敗を見分ける", () => {
    const d = base();
    expect(blockedOf(d.tasks[2], d, new Set())).toEqual({ kind: "waitingDeps", names: ["t2"] });
    d.tasks[1] = { ...d.tasks[1], status: "failed" };
    expect(blockedOf(d.tasks[2], d, new Set())).toEqual({ kind: "depFailed", names: ["t2"] });
  });
  it("承認前のプロジェクトのタスクは動かさない", () => {
    const d = base();
    d.projects = [project({ status: "cancelled" })];
    expect(readyTasks(d, new Set()).map((t) => t.id)).toEqual(["t4"]);
  });
  it("前の担当の報告を引き継ぐ", () => {
    const d = base();
    const h = handoffsFor(d.tasks[1], d);
    expect(h).toEqual([{ from: "佐藤", title: "t1", result: "画面を作りました" }]);
    const p = buildPrompt(suzuki, d.tasks[1], { goal: "ログイン機能を作る", handoffs: h });
    expect(p).toContain("引き継ぎ");
    expect(p).toContain("画面を作りました");
    expect(p).toContain("ログイン機能を作る");
  });
  it("全部終わったら最終報告の番", () => {
    const d = base();
    expect(projectsToReport(d, new Set())).toHaveLength(0);
    d.tasks = d.tasks.map((t) => ({ ...t, status: "done" }));
    expect(projectsToReport(d, new Set()).map((p) => p.id)).toEqual(["p"]);
    expect(projectsToReport(d, new Set(["m"]))).toHaveLength(0);
  });
  it("手で止めたタスクは自動で始めない", () => {
    let s = st(base());
    s = reducer(s, { type: "runStarted", run: run({ id: "r2", taskId: "t2", employeeId: "b" }) });
    s = reducer(s, { type: "runExit", runId: "r2", code: null, cancelled: true });
    const t2 = s.data.tasks.find((t) => t.id === "t2")!;
    expect(t2.status).toBe("todo");
    expect(t2.autoStart).toBe(false);
  });
});

import { goalWithContext } from "./workflow";
describe("プロジェクトの続き", () => {
  const done = () =>
    data({
      projects: [project({ status: "done", report: "## 報告\n次にやるとよいこと: テストを足す", reportRunId: "rr", planRunId: "pr", plan: [{ key: "t1", title: "x", prompt: "", assigneeId: "a", after: [] }] })],
      tasks: [task("t1", { projectId: "p", status: "done", title: "画面を作る" })],
    });
  it("追加の指示を出すと、前の報告を経過に残して、計画からやり直す", () => {
    let s = st(done());
    s = reducer(s, { type: "continueProject", id: "p", text: "テストも足して", now: 5 });
    const p = s.data.projects[0];
    expect(p.status).toBe("planning");
    expect(p.planRunId).toBeUndefined();
    expect(p.reportRunId).toBeUndefined();
    expect(p.report).toBeUndefined();
    expect(p.plan).toEqual([]);
    expect(p.history).toEqual([{ round: 1, report: "## 報告\n次にやるとよいこと: テストを足す", at: 5 }]);
    expect(p.followUps).toEqual([{ text: "テストも足して", at: 5 }]);
    // 空の指示では何もしない
    expect(reducer(st(done()), { type: "continueProject", id: "p", text: "  " }).data.projects[0].status).toBe("done");
  });
  it("マネージャーには、これまでの報告・終わったタスク・追加の指示を渡す", () => {
    let s = st(done());
    s = reducer(s, { type: "continueProject", id: "p", text: "テストも足して" });
    const g = goalWithContext(s.data.projects[0], s.data);
    expect(g).toContain("ログイン機能を作る");
    expect(g).toContain("これまでの最終報告（1 回目）");
    expect(g).toContain("- 画面を作る");
    expect(g).toContain("今回の追加の指示（これを進める）\nテストも足して");
    // 続きでないときは目標そのまま
    expect(goalWithContext(project(), data({}))).toBe("ログイン機能を作る");
  });
  it("続きのタスクが全部終わったら、また最終報告の番になる", () => {
    let s = st(done());
    s = reducer(s, { type: "continueProject", id: "p", text: "テストも足して" });
    s = { ...s, data: { ...s.data, projects: s.data.projects.map((p) => ({ ...p, status: "review" as const, plan: [{ key: "n1", title: "テスト", prompt: "", assigneeId: "a", after: [] }] })) } };
    s = reducer(s, { type: "approvePlan", id: "p" });
    expect(s.data.tasks.filter((t) => t.projectId === "p")).toHaveLength(2);
    expect(projectsToReport(s.data, new Set())).toHaveLength(0);
    s = { ...s, data: { ...s.data, tasks: s.data.tasks.map((t) => ({ ...t, status: "done" as const })) } };
    expect(projectsToReport(s.data, new Set()).map((p) => p.id)).toEqual(["p"]);
  });
});

describe("中止したプロジェクトの続き", () => {
  const stopped = () =>
    data({
      projects: [project({ status: "cancelled", planRunId: "pr" })],
      tasks: [
        task("t1", { projectId: "p", status: "done", title: "仕様" }),
        task("t2", { projectId: "p", status: "todo", title: "実装", autoStart: false, dependsOn: ["t1"] }),
        task("t3", { projectId: "p", status: "failed", title: "テスト", autoStart: false }),
      ],
    });
  it("追加の指示を出すと、終わらなかったタスクを見送り、計画し直す", () => {
    let s = st(stopped());
    s = reducer(s, { type: "continueProject", id: "p", text: "テストは後でいいので実装を急いで" });
    expect(s.data.projects[0].status).toBe("planning");
    // 最終報告がない回（中止）でも、回の記録を残す（画面で回ごとに並べるため）
    expect(s.data.projects[0].history).toHaveLength(1);
    expect(s.data.projects[0].history?.[0].report).toBe("");
    const byId = Object.fromEntries(s.data.tasks.map((t) => [t.id, t]));
    expect(byId.t1.superseded).toBeUndefined();
    expect(byId.t2.superseded).toBe(true);
    expect(byId.t3.superseded).toBe(true);
    const g = goalWithContext(s.data.projects[0], s.data);
    expect(g).toContain("途中で止まって終わらなかったタスク");
    expect(g).toContain("- 実装");
    // 見送ったタスクは、最終報告の時期の判断に数えない
    s = { ...s, data: { ...s.data, projects: s.data.projects.map((p) => ({ ...p, status: "running" as const })) } };
    expect(projectsToReport(s.data, new Set()).map((p) => p.id)).toEqual(["p"]);
  });
  it("中断したところから再開すると、終わらなかったタスクをまた自動で動かす", () => {
    const s = reducer(st(stopped()), { type: "resumeProject", id: "p" });
    expect(s.data.projects[0].status).toBe("running");
    const byId = Object.fromEntries(s.data.tasks.map((t) => [t.id, t]));
    expect(byId.t2).toMatchObject({ status: "todo", autoStart: true });
    expect(byId.t3).toMatchObject({ status: "todo", autoStart: true });
    expect(readyTasks(s.data, new Set()).map((t) => t.id)).toEqual(["t2"]);
  });
  it("計画の前に止めていたら、計画から立て直す", () => {
    const s = reducer(st(data({ projects: [project({ status: "cancelled" })] })), { type: "resumeProject", id: "p" });
    expect(s.data.projects[0].status).toBe("planning");
    expect(s.data.projects[0].planRunId).toBeUndefined();
  });
});

import { fullEmployees } from "./workflow";
describe("同時に進められる仕事の数", () => {
  const four = (max: number) =>
    data({
      settings: { ...initialData().settings, maxConcurrentPerEmployee: max },
      tasks: [task("x1"), task("x2"), task("x3"), task("y1", { assigneeId: "b" })],
    });
  it("1 件なら、同じ人は 1 件ずつ（別の人は同時に）", () => {
    expect(readyTasks(four(1), new Set()).map((t) => t.id)).toEqual(["x1", "y1"]);
  });
  it("2 件なら、同じ人にも 2 件まで同時に始める", () => {
    expect(readyTasks(four(2), new Set()).map((t) => t.id)).toEqual(["x1", "x2", "y1"]);
  });
  it("動いている仕事も数える", () => {
    const d = four(2);
    d.runs = [run({ id: "r1", employeeId: "a", status: "running" })];
    expect(readyTasks(d, fullEmployees(d)).map((t) => t.id)).toEqual(["x1", "y1"]);
    d.runs.push(run({ id: "r2", employeeId: "a", status: "running" }));
    expect(fullEmployees(d).has("a")).toBe(true);
    expect(readyTasks(d, fullEmployees(d)).map((t) => t.id)).toEqual(["y1"]);
  });
  it("マネージャーには、本当に必要なときだけつなぎ、独立したタスクは別の人に分けるよう頼む", () => {
    const p = buildPlanPrompt(boss, "目標", [sato, suzuki]);
    expect(p).toContain("本当に必要なときだけ");
    expect(p).toContain("独立したタスク");
    expect(p).toContain("別のメンバーに分ける");
  });
});
