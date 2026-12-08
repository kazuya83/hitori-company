import { describe, expect, it } from "vitest";
import { advance, pathLength, route } from "./officeLife";
import { buildScript } from "./officeScripts";
import { initialData } from "./data";
import { buildOffice } from "./iso";
import { emptyUsage, type Employee, type Run, type Task } from "./types";

describe("歩く道順", () => {
  it("同じ通路なら、通路に出て横に進んで入る", () => {
    const r = route({ x: 1, y: 2, aisleY: 0.5 }, { x: 5, y: 2.5, aisleY: 0.5 }, [3], 9);
    expect(r).toEqual([{ x: 1, y: 2 }, { x: 1, y: 0.5 }, { x: 5, y: 0.5 }, { x: 5, y: 2.5 }]);
  });
  it("違う通路なら、近い縦の通路を通る", () => {
    const r = route({ x: 1, y: 2, aisleY: 0.5 }, { x: 5, y: 7, aisleY: 6 }, [0.8, 3.2], 9);
    expect(r[2]).toEqual({ x: 3.2, y: 0.5 });
    expect(r[3]).toEqual({ x: 3.2, y: 6 });
  });
  it("ラウンジに行くときは、ラウンジの手前の縦の通路を通る", () => {
    const r = route({ x: 1, y: 2, aisleY: 0.5 }, { x: 12, y: 3, aisleY: 3 }, [0.8, 3.2], 9);
    expect(r.some((p) => p.x === 9)).toBe(true);
  });
  it("道順に沿って進む", () => {
    const path = [{ x: 3, y: 0 }, { x: 3, y: 4 }];
    expect(pathLength([{ x: 0, y: 0 }, ...path])).toBe(7);
    const r = advance({ x: 0, y: 0 }, path, 5);
    expect(r.pos).toEqual({ x: 3, y: 2 });
    expect(r.path).toEqual([{ x: 3, y: 4 }]);
  });
  it("机の島の通路とラウンジの場所がある", () => {
    const l = buildOffice(3);
    expect(l.loungeSpots.length).toBeGreaterThanOrEqual(4);
    expect(l.aisleXs.length).toBeGreaterThanOrEqual(1);
    expect(l.seats.every((s) => typeof s.aisleY === "number")).toBe(true);
  });
});

describe("報告・引き継ぎの台本", () => {
  const emp = (id: string, name: string, kind: Employee["kind"] = "member"): Employee => ({
    id, name, kind, role: "", instructions: "", agent: "claude", model: "", workdir: "/tmp", permissionMode: "acceptEdits",
    allowedTools: "", avatar: "preset:0", color: "#000", createdAt: 0,
  });
  const task = (id: string, over: Partial<Task> = {}): Task => ({
    id, title: id, prompt: "", assigneeId: "a", status: "done", createdAt: 0, updatedAt: 0, dependsOn: [], autoStart: true, ...over,
  });
  const run: Run = {
    id: "r1", kind: "task", taskId: "t1", taskTitle: "t1", employeeId: "a", agent: "claude", followUp: false, prompt: "",
    startedAt: 0, status: "success", costUsd: 0, usage: emptyUsage(),
  };
  const base = { ...initialData(), employees: [emp("m", "部長", "manager"), emp("a", "佐藤"), emp("b", "鈴木")] };

  it("プロジェクトならマネージャーに報告し、次の担当に引き継ぐ", () => {
    const d = {
      ...base,
      projects: [{ id: "p", title: "", goal: "", managerId: "m", status: "running" as const, autoApprove: false, plan: [], createdAt: 0, updatedAt: 0 }],
      tasks: [task("t1", { projectId: "p", title: "画面を作る" }), task("t2", { assigneeId: "b", dependsOn: ["t1"], title: "レビュー", status: "running" })],
    };
    const s = buildScript(run, d)!;
    expect(s.actorId).toBe("a");
    expect(s.steps).toEqual([
      { goto: "visit", personId: "m" },
      { say: "部長さん、「画面を作る」終わりました！", ms: 2800, reply: { personId: "m", text: "お疲れさま、ありがとう！" } },
      { goto: "visit", personId: "b" },
      { say: "鈴木さん、「レビュー」お願いします！", ms: 2800, reply: { personId: "b", text: "了解です、引き継ぎます！" } },
    ]);
  });
  it("次も自分の担当で、プロジェクトでもなければ、どこにも行かない", () => {
    const d = { ...base, tasks: [task("t1"), task("t2", { dependsOn: ["t1"] })] };
    expect(buildScript(run, d)).toBeNull();
  });
});
